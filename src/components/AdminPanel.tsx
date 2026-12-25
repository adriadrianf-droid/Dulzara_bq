import React, { useState, lazy, Suspense } from 'react';
import {
  Package,
  ShoppingBag,
  TrendingUp,
  AlertTriangle,
  Plus,
  Edit2,
  Trash2,
  CheckCircle,
  Clock,
  Truck,
  CheckCheck,
  Search,
  MessageCircle,
  Save,
  RotateCcw,
  LogOut,
  ArrowLeft,
  Settings,
  Layers,
  Sparkles,
  Database,
  Loader2,
  Upload,
  Image as ImageIcon,
  Heart,
  Tag,
  Building2,
  CheckSquare,
  Square,
  ArrowRightLeft,
  Lock,
  ClipboardList,
  X,
  FolderTree,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  CloudUpload,
  EyeOff,
  ShieldCheck,
  BarChart3,
} from 'lucide-react';
import {
  Product,
  Brand,
  CategoryItem,
  Order,
  OrderStatus,
  StoreSettings,
  VariantType,
  ProductShade,
  ShadeFinish,
  ProductSource,
  SupplierAvailabilityStatus,
  ProductInventoryRecord,
  OFFICIAL_CATEGORIES,
} from '../types/store';
import {
  formatCOP,
  formatDateCO,
  getVariantLabel,
  getCartItemKey,
  createWhatsAppUrl,
} from '../utils/formatters';
import {
  isCatalogShadeAvailable,
  resolveOrderItemSource,
} from '../utils/availability';
import {
  storeService,
  DEFAULT_HERO_SETTINGS,
  computeProductStock,
  normalizeStoreSettings,
  AdminTabKey,
  OrdersSyncMeta,
  OrderServerIntegrityCheck,
  getEffectiveOrderTrustStatus,
} from '../services/storeService';
import { AdminUser } from '../services/authService';
import { BeautyImage } from './BeautyImage';
import { SwatchCircle } from './SwatchCircle';
import { AdminBrandsTab } from './AdminBrandsTab';
import { AdminCategoriesTab } from './AdminCategoriesTab';
import {
  finalizeAdminImage,
  isBase64DataUrl,
  isCloudinaryConfigured,
} from '../utils/imageStorage';

const AdminReportsTab = lazy(() =>
  import('./AdminReportsTab').then((m) => ({ default: m.AdminReportsTab }))
);
const AdminLandingsTab = lazy(() =>
  import('./AdminLandingsTab').then((m) => ({ default: m.AdminLandingsTab }))
);

const MAKEUP_QUICK_PALETTE: { name: string; hex: string }[] = [
  { name: 'Claro Marfil', hex: '#F3DFC8' },
  { name: 'Beige Natural', hex: '#E5C29F' },
  { name: 'Trigo Medio', hex: '#C89B73' },
  { name: 'Perla Champagne', hex: '#F7E3D4' },
  { name: 'Rosa Dulce', hex: '#E88CA5' },
  { name: 'Rosa Cuarzo', hex: '#EBB3C0' },
  { name: 'Fresa Mágico', hex: '#D94E6A' },
  { name: 'Cereza Jugosa', hex: '#A8243B' },
  { name: 'Nude Café', hex: '#A66B5B' },
  { name: 'Bronce Sol', hex: '#C98E70' },
  { name: 'Café Oscuro', hex: '#4A3228' },
  { name: 'Negro Intenso', hex: '#1C191A' },
];

/**
 * Convierte un texto de precio en pesos colombianos (donde el punto '.' separa miles
 * y no se usan centavos) a un número entero puro y seguro para cálculos y base de datos.
 */
const parseCOPInteger = (raw: string | number | undefined | null): number => {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? Math.max(0, Math.round(raw)) : 0;
  }
  const digitsOnly = String(raw ?? '').replace(/\D+/g, '');
  if (!digitsOnly) return 0;
  const parsed = parseInt(digitsOnly, 10);
  return Number.isFinite(parsed) ? Math.max(0, parsed) : 0;
};

/**
 * Formatea un valor numérico o cadena de dígitos con puntos separadores de miles (ej: 45000 -> "45.000").
 * Si está vacío, devuelve "" para permitir borrar todo el contenido sin forzar un 0.
 */
const formatCOPInputString = (raw: string | number | undefined | null): string => {
  if (raw === undefined || raw === null || raw === '') return '';
  const digitsOnly = String(raw).replace(/\D+/g, '');
  if (!digitsOnly) return '';
  const parsed = parseInt(digitsOnly, 10);
  if (!Number.isFinite(parsed)) return '';
  return new Intl.NumberFormat('es-CO', { maximumFractionDigits: 0 }).format(parsed);
};

interface AdminPanelProps {
  user: AdminUser;
  onLogout: () => void;
  onBackToStore: () => void;
  products: Product[];
  brands: Brand[];
  categories?: CategoryItem[];
  orders: Order[];
  hasLoadedOrders?: boolean;
  ordersSyncMeta?: OrdersSyncMeta;
  inventoryMap: Record<string, ProductInventoryRecord>;
  settings: StoreSettings;
  onRefreshData: () => void;
  onSyncTab?: (tab: AdminTabKey) => Promise<void>;
  onLoadOrdersOnly?: () => Promise<void>;
  onFullResyncOrders?: () => Promise<void>;
  onHideOrders?: () => void;
  onSyncFromCloud?: () => Promise<void>;
}

export const AdminPanel: React.FC<AdminPanelProps> = ({
  user,
  onLogout,
  onBackToStore,
  products,
  brands,
  categories = [],
  orders,
  hasLoadedOrders = false,
  ordersSyncMeta,
  inventoryMap = {},
  settings,
  onRefreshData,
  onSyncTab,
  onLoadOrdersOnly,
  onFullResyncOrders,
  onHideOrders,
  onSyncFromCloud,
}) => {
  const [activeTab, setActiveTab] = useState<AdminTabKey>('pedidos');
  const [brandCreateTrigger, setBrandCreateTrigger] = useState(0);
  const [categoryCreateTrigger, setCategoryCreateTrigger] = useState(0);
  const [landingsRefreshNonce, setLandingsRefreshNonce] = useState(0);
  const [isSyncingCloud, setIsSyncingCloud] = useState(false);
  const [isLoadingOrdersOnly, setIsLoadingOrdersOnly] = useState(false);
  const [isFullResyncingOrders, setIsFullResyncingOrders] = useState(false);
  const lastSyncClickAtRef = React.useRef<number>(0);
  const [isMigratingCloud, setIsMigratingCloud] = useState(false);
  const [migrationProgress, setMigrationProgress] = useState<{
    current: number;
    total: number;
    label: string;
  } | null>(null);

  // Dynamic category list for dropdowns (Firestore categories with fallback to OFFICIAL_CATEGORIES)
  const categoryOptions = React.useMemo<CategoryItem[]>(() => {
    if (categories.length > 0) return categories;
    return OFFICIAL_CATEGORIES.map((name, idx) => ({
      id: `fallback-${idx}`,
      name,
      slug: name.toLowerCase(),
      order: idx,
      subcategories: [],
    }));
  }, [categories]);

  const categoryNamesList = React.useMemo(() => {
    const names = categoryOptions.map((c) => c.name);
    for (const p of products) {
      if (p.category && !names.includes(p.category)) {
        names.push(p.category);
      }
    }
    return names;
  }, [categoryOptions, products]);
  
  // Orders filter & search
  const [orderStatusFilter, setOrderStatusFilter] = useState<string>('todos');
  const [orderFulfillmentFilter, setOrderFulfillmentFilter] = useState<'todos' | 'con_proveedor' | 'solo_stock'>('todos');
  const [orderSearchQuery, setOrderSearchQuery] = useState('');
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [orderIntegrityMap, setOrderIntegrityMap] = useState<Record<string, OrderServerIntegrityCheck>>({});
  const [serviceAccountHealthy, setServiceAccountHealthy] = useState<boolean | null>(null);

  React.useEffect(() => {
    let cancelled = false;
    fetch('/api/orders?health=1', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data && typeof data.serviceAccount === 'boolean') {
          setServiceAccountHealthy(data.serviceAccount);
        }
      })
      .catch(() => {
        // Silent in local dev where serverless API may not be running
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const [tamperedOverrideTarget, setTamperedOverrideTarget] = useState<{
    orderId: string;
    targetStatus: OrderStatus;
    reasonKind: 'tampered' | 'verification_unavailable';
  } | null>(null);
  const [tamperedOverrideReason, setTamperedOverrideReason] = useState('');
  const [isSubmittingTamperedOverride, setIsSubmittingTamperedOverride] = useState(false);

  React.useEffect(() => {
    if (!hasLoadedOrders || orders.length === 0) {
      setOrderIntegrityMap({});
      return;
    }
    let cancelled = false;
    void storeService.verifyLoadedOrdersIntegrity(orders).then((results) => {
      if (!cancelled) {
        setOrderIntegrityMap(results);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [hasLoadedOrders, orders]);

  // Products filter, provenance organization & batch selection
  const [productSourceFilter, setProductSourceFilter] = useState<'todos' | ProductSource>('todos');
  const [supplierStatusFilter, setSupplierStatusFilter] = useState<'todos' | SupplierAvailabilityStatus>('todos');
  const [productCategoryFilter, setProductCategoryFilter] = useState<string>('todos');
  const [productSearchQuery, setProductSearchQuery] = useState('');
  const [selectedProductIds, setSelectedProductIds] = useState<Set<string>>(new Set());
  const [bulkSupplierStatusMode, setBulkSupplierStatusMode] = useState<'auto' | SupplierAvailabilityStatus>('auto');
  const [isBulkUpdatingSource, setIsBulkUpdatingSource] = useState(false);
  const [updatingStatusProductId, setUpdatingStatusProductId] = useState<string | null>(null);

  // Product Modal (Create / Edit)
  const [isProductModalOpen, setIsProductModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [hasVariants, setHasVariants] = useState(false);
  const [productFormData, setProductFormData] = useState<{
    name: string;
    shortDescription: string;
    description: string;
    price: string;
    originalPrice: string;
    category: Product['category'];
    categoryId: string;
    subcategory: string;
    subcategoryId: string;
    stock: number;
    source: ProductSource;
    supplierStatus: SupplierAvailabilityStatus;
    supplierCost: string;
    imageUrl: string;
    galleryImages: string[];
    isFeatured: boolean;
    isRecognizedBrand: boolean;
    brandId: string;
    benefits: string;
    ingredients: string;
    howToUse: string;
    variantType: VariantType;
    shades: ProductShade[];
  }>({
    name: '',
    shortDescription: '',
    description: '',
    price: '',
    originalPrice: '',
    category: 'Rostro',
    categoryId: '',
    subcategory: '',
    subcategoryId: '',
    stock: 10,
    source: 'nuestro_stock',
    supplierStatus: 'disponible',
    supplierCost: '',
    imageUrl: '',
    galleryImages: [],
    isFeatured: false,
    isRecognizedBrand: false,
    brandId: '',
    benefits: '',
    ingredients: '',
    howToUse: '',
    variantType: 'tono',
    shades: [],
  });

  // Settings form state
  const [settingsForm, setSettingsForm] = useState<StoreSettings>(() =>
    normalizeStoreSettings(settings)
  );
  const [settingsSavedMessage, setSettingsSavedMessage] = useState(false);
  const [isSavingSettings, setIsSavingSettings] = useState(false);
  const [adminActionFeedback, setAdminActionFeedback] = useState<{
    message: string;
    variant: 'success' | 'error';
  } | null>(null);

  React.useEffect(() => {
    setSettingsForm(normalizeStoreSettings(settings));
  }, [settings]);

  // In-app Confirmation Modal States (replaces blocked native confirm dialogs)
  const [orderToDelete, setOrderToDelete] = useState<{ id: string; customerName: string; total: number } | null>(null);
  const [isDeletingOrder, setIsDeletingOrder] = useState(false);

  const [productToDelete, setProductToDelete] = useState<{ id: string; name: string } | null>(null);
  const [isDeletingProduct, setIsDeletingProduct] = useState(false);

  const [showResetCatalogModal, setShowResetCatalogModal] = useState(false);
  const [isResettingCatalog, setIsResettingCatalog] = useState(false);

  const showFeedback = (msg: string, variant?: 'success' | 'error') => {
    const inferredVariant: 'success' | 'error' =
      variant ??
      (/^(error|no se pudo|ocurri[oó] un error|firebase rechaz[oó]|tu sesi[oó]n|los datos o la imagen)/i.test(
        msg.trim()
      )
        ? 'error'
        : 'success');
    setAdminActionFeedback({ message: msg, variant: inferredVariant });
    setTimeout(
      () => {
        setAdminActionFeedback((current) => (current?.message === msg ? null : current));
      },
      inferredVariant === 'error' ? 6500 : 3500
    );
  };

  // Image compression states
  const [isCompressingHeroImage, setIsCompressingHeroImage] = useState(false);
  const [isCompressingProductImage, setIsCompressingProductImage] = useState(false);
  const [isCompressingGalleryImage, setIsCompressingGalleryImage] = useState(false);
  const [compressingShadeId, setCompressingShadeId] = useState<string | null>(null);
  const [isSavingProduct, setIsSavingProduct] = useState(false);
  const isSavingProductRef = React.useRef(false);
  const [productFormError, setProductFormError] = useState<string | null>(null);

  React.useEffect(() => {
    const hasOpenModal =
      showResetCatalogModal ||
      Boolean(productToDelete) ||
      Boolean(orderToDelete) ||
      isProductModalOpen ||
      Boolean(selectedOrder);
    if (!hasOpenModal) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (showResetCatalogModal && !isResettingCatalog) {
        setShowResetCatalogModal(false);
      } else if (productToDelete && !isDeletingProduct) {
        setProductToDelete(null);
      } else if (orderToDelete && !isDeletingOrder) {
        setOrderToDelete(null);
      } else if (isProductModalOpen && !isSavingProduct) {
        setIsProductModalOpen(false);
      } else if (selectedOrder) {
        setSelectedOrder(null);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    showResetCatalogModal,
    isResettingCatalog,
    productToDelete,
    isDeletingProduct,
    orderToDelete,
    isDeletingOrder,
    isProductModalOpen,
    isSavingProduct,
    selectedOrder,
  ]);

  const compressImageFromDevice = (
    file: File,
    maxDim = 760,
    quality = 0.8,
    maxDataUrlLength = 190000
  ): Promise<string> => {
    return new Promise((resolve, reject) => {
      if (!file.type.startsWith('image/')) {
        reject(new Error('Por favor selecciona un archivo de imagen válido.'));
        return;
      }
      const reader = new FileReader();
      reader.onload = (event) => {
        const img = new Image();
        img.onload = () => {
          const canvas = document.createElement('canvas');
          let width = img.width;
          let height = img.height;

          if (width > maxDim || height > maxDim) {
            if (width > height) {
              height = Math.round((height * maxDim) / width);
              width = maxDim;
            } else {
              width = Math.round((width * maxDim) / height);
              height = maxDim;
            }
          }

          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            reject(new Error('No se pudo inicializar el procesador de imagen.'));
            return;
          }
          ctx.drawImage(img, 0, 0, width, height);

          const encodeAtQuality = (q: number): string => {
            let out = '';
            try {
              out = canvas.toDataURL('image/webp', q);
            } catch {
              out = '';
            }
            if (!out || !out.startsWith('data:image/webp')) {
              out = canvas.toDataURL('image/jpeg', q);
            }
            return out;
          };

          let compressedData = encodeAtQuality(quality);
          // Step down quality iteratively so Base64 fallbacks stay strictly below Firestore rule limits
          const qualitySteps = [Math.max(0.55, quality * 0.72), 0.5, 0.42, 0.34];
          for (const nextQ of qualitySteps) {
            if (compressedData.length <= maxDataUrlLength) break;
            compressedData = encodeAtQuality(nextQ);
          }
          resolve(compressedData);
        };
        img.onerror = () => reject(new Error('No se pudo procesar la imagen seleccionada.'));
        img.src = event.target?.result as string;
      };
      reader.onerror = () => reject(new Error('No se pudo leer el archivo desde el dispositivo.'));
      reader.readAsDataURL(file);
    });
  };

  const handleHeroFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setIsCompressingHeroImage(true);
    try {
      const compressedData = await compressImageFromDevice(file, 1200, 0.82, 260000);
      const { url, hostedInCloud } = await finalizeAdminImage(compressedData, 'dulzara/hero');
      setSettingsForm((prev) => ({
        ...prev,
        heroImageUrl: url,
      }));
      showFeedback(
        hostedInCloud
          ? '¡Imagen subida a Cloudinary con éxito! Haz clic en "Guardar Portada" para publicarla.'
          : '¡Imagen optimizada con éxito! Haz clic en "Guardar Portada" para publicarla.',
        'success'
      );
    } catch (err) {
      showFeedback(
        err instanceof Error ? err.message : 'No se pudo procesar la imagen.',
        'error'
      );
    } finally {
      setIsCompressingHeroImage(false);
    }
  };

  const handleProductImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setProductFormError(null);
    setIsCompressingProductImage(true);
    try {
      const compressedData = await compressImageFromDevice(file, 760, 0.8);
      const { url } = await finalizeAdminImage(compressedData, 'dulzara/products');
      setProductFormData((prev) => ({
        ...prev,
        imageUrl: url,
      }));
    } catch (err) {
      setProductFormError(
        err instanceof Error ? err.message : 'No se pudo adjuntar la foto del producto.'
      );
    } finally {
      setIsCompressingProductImage(false);
    }
  };

  const handleGalleryImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;

    const remainingSlots = Math.max(0, 4 - productFormData.galleryImages.length);
    if (remainingSlots <= 0) {
      setProductFormError('Puedes agregar hasta 4 fotos adicionales por producto.');
      return;
    }

    setProductFormError(null);
    setIsCompressingGalleryImage(true);
    try {
      const uploadedList: string[] = [];
      for (const file of files.slice(0, remainingSlots)) {
        const compressedData = await compressImageFromDevice(file, 760, 0.78, 140000);
        const { url } = await finalizeAdminImage(compressedData, 'dulzara/products');
        uploadedList.push(url);
      }
      if (uploadedList.length > 0) {
        setProductFormData((prev) => ({
          ...prev,
          galleryImages: [...prev.galleryImages, ...uploadedList].slice(0, 4),
        }));
      }
    } catch (err) {
      setProductFormError(
        err instanceof Error ? err.message : 'No se pudo adjuntar la foto adicional.'
      );
    } finally {
      setIsCompressingGalleryImage(false);
    }
  };

  const handleRemoveGalleryImage = (index: number) => {
    setProductFormData((prev) => ({
      ...prev,
      galleryImages: prev.galleryImages.filter((_, idx) => idx !== index),
    }));
  };

  const handleMoveGalleryImage = (index: number, direction: -1 | 1) => {
    setProductFormData((prev) => {
      const target = index + direction;
      if (target < 0 || target >= prev.galleryImages.length) return prev;
      const next = [...prev.galleryImages];
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved);
      return { ...prev, galleryImages: next };
    });
  };

  const handleShadeImageUpload = async (
    shadeId: string,
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setProductFormError(null);
    setCompressingShadeId(shadeId);
    try {
      const compressedData = await compressImageFromDevice(file, 600, 0.78);
      const { url } = await finalizeAdminImage(compressedData, 'dulzara/shades');
      handleUpdateShadeRow(shadeId, { imageUrl: url });
    } catch (err) {
      setProductFormError(
        err instanceof Error ? err.message : 'No se pudo adjuntar la foto del tono.'
      );
    } finally {
      setCompressingShadeId(null);
    }
  };

  const handleRestoreHeroDefaults = () => {
    setSettingsForm((prev) => ({
      ...prev,
      ...DEFAULT_HERO_SETTINGS,
    }));
    showFeedback('Textos e imagen de la portada restaurados a los valores oficiales. Guarda para confirmar.');
  };

  // Sync settings whenever updated settings arrive
  React.useEffect(() => {
    const s = { ...settings };
    if (!s.heroButtonText || s.heroButtonText.includes('favoritos') || s.heroButtonText === 'Explorar Catálogo') {
      s.heroButtonText = 'Explorar Catálogo ✦';
    }
    setSettingsForm(s);
  }, [settings]);

  // Keep selectedOrder synced when orders update in real time
  React.useEffect(() => {
    setSelectedOrder((prev) => {
      if (!prev) return null;
      return orders.find((o) => o.id === prev.id) || null;
    });
  }, [orders]);

  const getProductInv = React.useCallback(
    (productId: string): ProductInventoryRecord =>
      inventoryMap[productId] || {
        productId,
        source: 'nuestro_stock',
        updatedAt: '',
      },
    [inventoryMap]
  );

  const getOrderSourceSummary = React.useCallback((order: Order) => {
    let ownUnits = 0;
    let supplierUnits = 0;
    let ownLines = 0;
    let supplierLines = 0;
    for (const it of order.items) {
      if (resolveOrderItemSource(it) === 'la_cosmetics') {
        supplierUnits += it.quantity;
        supplierLines += 1;
      } else {
        ownUnits += it.quantity;
        ownLines += 1;
      }
    }
    return {
      ownUnits,
      supplierUnits,
      ownLines,
      supplierLines,
      hasOwn: ownLines > 0,
      hasSupplier: supplierLines > 0,
    };
  }, []);

  // Derived real KPI metrics (strictly authentic; low-stock alerts only count physical own stock)
  const confirmedOrders = orders.filter((o) => o.status !== 'pendiente');
  const confirmedSalesRevenue = confirmedOrders.reduce((sum, o) => sum + o.total, 0);
  const pendingOrdersCount = orders.filter((o) => o.status === 'pendiente').length;
  const ownStockProducts = products.filter(
    (p) => getProductInv(p.id).source === 'nuestro_stock'
  );
  const supplierProducts = products.filter(
    (p) => getProductInv(p.id).source === 'la_cosmetics'
  );
  const lowStockCount = ownStockProducts.filter((p) => p.stock <= 3).length;

  // Filtered orders (status + fulfillment source + search)
  const filteredOrders = orders.filter((order) => {
    const matchesStatus =
      orderStatusFilter === 'todos' || order.status === orderStatusFilter;
    const summary = getOrderSourceSummary(order);
    const matchesFulfillment =
      orderFulfillmentFilter === 'todos' ||
      (orderFulfillmentFilter === 'con_proveedor' && summary.hasSupplier) ||
      (orderFulfillmentFilter === 'solo_stock' && !summary.hasSupplier);
    const query = orderSearchQuery.toLowerCase().trim();
    const matchesSearch =
      !query ||
      order.id.toLowerCase().includes(query) ||
      order.customer.fullName.toLowerCase().includes(query) ||
      order.customer.city.toLowerCase().includes(query) ||
      order.customer.phone.includes(query);
    return matchesStatus && matchesFulfillment && matchesSearch;
  });

  const brandById = React.useMemo(() => {
    const map = new Map<string, Brand>();
    for (const b of brands) {
      map.set(b.id, b);
    }
    return map;
  }, [brands]);

  // Step 1: products matching current category & search (used for dynamic provenance counters)
  const searchAndCategoryProducts = products.filter((product) => {
    const matchesCategory =
      productCategoryFilter === 'todos' || product.category === productCategoryFilter;
    const query = productSearchQuery.toLowerCase().trim();
    const linkedBrand =
      product.isRecognizedBrand && product.brandId
        ? brandById.get(product.brandId)
        : undefined;
    const matchesSearch =
      !query ||
      product.name.toLowerCase().includes(query) ||
      product.description.toLowerCase().includes(query) ||
      (linkedBrand ? linkedBrand.name.toLowerCase().includes(query) : false);
    return matchesCategory && matchesSearch;
  });

  const sourceCounts = React.useMemo(() => {
    let own = 0;
    let supplier = 0;
    for (const p of searchAndCategoryProducts) {
      if (getProductInv(p.id).source === 'la_cosmetics') {
        supplier += 1;
      } else {
        own += 1;
      }
    }
    return {
      todos: searchAndCategoryProducts.length,
      nuestro_stock: own,
      la_cosmetics: supplier,
    };
  }, [searchAndCategoryProducts, getProductInv]);

  // Step 2: apply provenance filter + optional supplier availability filter
  const filteredProducts = searchAndCategoryProducts.filter((product) => {
    const inv = getProductInv(product.id);
    if (productSourceFilter !== 'todos' && inv.source !== productSourceFilter) {
      return false;
    }
    if (
      productSourceFilter === 'la_cosmetics' &&
      supplierStatusFilter !== 'todos'
    ) {
      const effectiveStatus: SupplierAvailabilityStatus =
        inv.supplierStatus ||
        (product.catalogAvailability === 'available'
          ? 'disponible'
          : 'pendiente_confirmacion');
      if (effectiveStatus !== supplierStatusFilter) return false;
    }
    return true;
  });

  // Keep selectedProductIds clean if products are deleted
  React.useEffect(() => {
    const existingIds = new Set(products.map((p) => p.id));
    setSelectedProductIds((prev) => {
      let pruned = false;
      const next = new Set<string>();
      for (const id of prev) {
        if (existingIds.has(id)) {
          next.add(id);
        } else {
          pruned = true;
        }
      }
      return pruned ? next : prev;
    });
  }, [products]);

  React.useEffect(() => {
    if (selectedProductIds.size === 0) {
      setBulkSupplierStatusMode('auto');
    }
  }, [selectedProductIds.size]);

  const visibleProductIds = React.useMemo(
    () => filteredProducts.map((p) => p.id),
    [filteredProducts]
  );

  const allVisibleSelected =
    visibleProductIds.length > 0 &&
    visibleProductIds.every((id) => selectedProductIds.has(id));

  const toggleProductSelection = (productId: string) => {
    setSelectedProductIds((prev) => {
      const next = new Set(prev);
      if (next.has(productId)) {
        next.delete(productId);
      } else {
        next.add(productId);
      }
      return next;
    });
  };

  const toggleSelectAllVisibleProducts = () => {
    setSelectedProductIds((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        for (const id of visibleProductIds) next.delete(id);
      } else {
        for (const id of visibleProductIds) next.add(id);
      }
      return next;
    });
  };

  // Status Change handler
  const handleStatusChange = async (
    orderId: string,
    newStatus: OrderStatus,
    overrideOptions?: {
      allowTamperedOverride?: boolean;
      allowManualIntegrityOverride?: boolean;
      manualReviewReason?: string;
    }
  ) => {
    try {
      const prevOrder = orders.find((o) => o.id === orderId);
      const prevStatus = prevOrder?.status || 'pendiente';
      const wasDeducted =
        typeof prevOrder?.stockDeducted === 'boolean'
          ? prevOrder.stockDeducted
          : prevStatus !== 'pendiente';
      const willBeDeducted = newStatus !== 'pendiente';
      const summary = prevOrder ? getOrderSourceSummary(prevOrder) : null;

      await storeService.updateOrderStatus(orderId, newStatus, undefined, overrideOptions);
      if (tamperedOverrideTarget?.orderId === orderId) {
        setTamperedOverrideTarget(null);
        setTamperedOverrideReason('');
      }
      onRefreshData();
      if (selectedOrder && selectedOrder.id === orderId) {
        const refreshed = storeService.getOrders().find((o) => o.id === orderId);
        setSelectedOrder(
          refreshed || {
            ...selectedOrder,
            status: newStatus,
            stockDeducted: willBeDeducted,
          }
        );
      }

      let stockMsg = '';
      if (!wasDeducted && willBeDeducted) {
        stockMsg =
          summary && !summary.hasOwn
            ? ' (productos de L.A. Cosmetics · sin descuento de bodega propia)'
            : summary && summary.hasSupplier
            ? ' (existencias propias descontadas · ítems de L.A. Cosmetics pendientes de compra)'
            : ' (existencias descontadas de nuestro stock)';
      } else if (wasDeducted && !willBeDeducted) {
        stockMsg =
          summary && !summary.hasOwn
            ? ''
            : ' (existencias propias restauradas a nuestro stock)';
      }
      showFeedback(`Pedido #${orderId} actualizado a estado "${newStatus.toUpperCase()}"${stockMsg}.`);
    } catch (e) {
      const errCode = (e as { code?: string } | null)?.code;
      if (
        errCode === 'integrity-tampered' ||
        errCode === 'integrity-verification-unavailable'
      ) {
        const targetOrder = orders.find((o) => o.id === orderId) || selectedOrder;
        if (targetOrder && targetOrder.id === orderId) {
          setSelectedOrder(targetOrder);
        }
        setTamperedOverrideTarget({
          orderId,
          targetStatus: newStatus,
          reasonKind:
            errCode === 'integrity-tampered' ? 'tampered' : 'verification_unavailable',
        });
        setTamperedOverrideReason('');
        setOrderIntegrityMap(storeService.getOrderIntegrityMap());
      }
      console.error('Error updating status:', e);
      showFeedback(
        e instanceof Error
          ? e.message
          : 'No se pudo actualizar el estado del pedido.'
      );
    }
  };

  // Stock Quick Adjust (Nuestro stock only)
  const handleQuickStockChange = async (productId: string, currentStock: number, delta: number) => {
    const newStock = Math.max(0, currentStock + delta);
    try {
      await storeService.updateStock(productId, newStock);
      onRefreshData();
      showFeedback(`Stock físico actualizado a ${newStock} unidades.`);
    } catch (e) {
      console.error('Error updating stock:', e);
      showFeedback(
        e instanceof Error ? e.message : 'No se pudo actualizar el stock.'
      );
    }
  };

  // Inline Supplier Availability Quick Update (L.A. Cosmetics)
  const handleQuickSupplierStatusChange = async (
    productId: string,
    status: SupplierAvailabilityStatus
  ) => {
    setUpdatingStatusProductId(productId);
    try {
      await storeService.updateSupplierStatus(productId, status);
      onRefreshData();
      const labels: Record<SupplierAvailabilityStatus, string> = {
        disponible: 'Disponible (visible para compra)',
        agotado_temporal: 'Temporalmente agotado (oculto en tienda)',
        pendiente_confirmacion: 'Pendiente de confirmación (oculto en tienda)',
      };
      showFeedback(`Disponibilidad L.A. Cosmetics actualizada: ${labels[status]}.`);
    } catch (e) {
      console.error('Error updating supplier status:', e);
      showFeedback(
        e instanceof Error
          ? e.message
          : 'No se pudo actualizar la disponibilidad con el proveedor.'
      );
    } finally {
      setUpdatingStatusProductId(null);
    }
  };

  // Bulk Provenance / Supplier Availability Reassignment
  const handleBulkUpdateSource = async (
    targetSource: ProductSource,
    statusOverride?: 'auto' | SupplierAvailabilityStatus,
    keepSelection = false
  ) => {
    if (selectedProductIds.size === 0 || isBulkUpdatingSource) return;
    const effectiveStatusMode = statusOverride ?? bulkSupplierStatusMode;
    setIsBulkUpdatingSource(true);
    try {
      const ids = Array.from(selectedProductIds);
      const count = await storeService.bulkUpdateProductSource(
        ids,
        targetSource,
        effectiveStatusMode
      );
      if (!keepSelection) {
        setSelectedProductIds(new Set());
        setBulkSupplierStatusMode('auto');
      }
      onRefreshData();

      if (targetSource === 'la_cosmetics' && effectiveStatusMode !== 'auto') {
        const statusLabels: Record<SupplierAvailabilityStatus, string> = {
          disponible: 'Disponible',
          agotado_temporal: 'Temporalmente agotado',
          pendiente_confirmacion: 'Pendiente de confirmación',
        };
        showFeedback(
          `Se actualizaron ${count} ${count === 1 ? 'referencia' : 'referencias'} a «${statusLabels[effectiveStatusMode]}».`
        );
      } else {
        const targetLabel =
          targetSource === 'la_cosmetics' ? 'L.A. Cosmetics' : 'Nuestro stock';
        showFeedback(
          `Se actualizaron ${count} ${count === 1 ? 'referencia' : 'referencias'} a «${targetLabel}».`
        );
      }
    } catch (e) {
      console.error('Error updating provenance in bulk:', e);
      if (statusOverride) {
        setBulkSupplierStatusMode('auto');
      }
      showFeedback(
        e instanceof Error
          ? e.message
          : 'No se pudo cambiar el estado de los productos seleccionados.'
      );
    } finally {
      setIsBulkUpdatingSource(false);
    }
  };

  const handleBulkSupplierStatusSelectChange = (
    nextMode: 'auto' | SupplierAvailabilityStatus
  ) => {
    setBulkSupplierStatusMode(nextMode);
    if (nextMode !== 'auto' && selectedProductIds.size > 0) {
      void handleBulkUpdateSource('la_cosmetics', nextMode, true);
    }
  };

  // Open Create Product
  const handleOpenCreateProduct = () => {
    setEditingProduct(null);
    setHasVariants(false);
    setProductFormError(null);
    const defaultCat = categoryOptions[0];
    setProductFormData({
      name: '',
      shortDescription: '',
      description: '',
      price: '',
      originalPrice: '',
      category: defaultCat ? defaultCat.name : 'Rostro',
      categoryId: defaultCat && !defaultCat.id.startsWith('fallback-') ? defaultCat.id : '',
      subcategory: '',
      subcategoryId: '',
      stock: 15,
      source: 'nuestro_stock',
      supplierStatus: 'disponible',
      supplierCost: '',
      imageUrl: '',
      galleryImages: [],
      isFeatured: false,
      isRecognizedBrand: false,
      brandId: '',
      benefits: 'Fórmula hidratante\nAlta duración\nCruelty-free',
      ingredients: 'Extractos botánicos, Vitamina E, Aceite de Jojoba',
      howToUse: 'Aplicar suavemente sobre el rostro con movimientos circulares.',
      variantType: 'tono',
      shades: [],
    });
    setIsProductModalOpen(true);
  };

  // Open Edit Product
  const handleOpenEditProduct = (prod: Product) => {
    setEditingProduct(prod);
    setProductFormError(null);
    const inv = getProductInv(prod.id);
    const isSupplier = inv.source === 'la_cosmetics';
    const prodHasShades = Array.isArray(prod.shades) && prod.shades.length > 0;
    const linkedValidBrand = Boolean(
      prod.isRecognizedBrand && prod.brandId && brands.some((b) => b.id === prod.brandId)
    );
    const effectiveSupplierStatus: SupplierAvailabilityStatus =
      inv.supplierStatus ||
      (prod.catalogAvailability === 'available'
        ? 'disponible'
        : prod.stock > 0
        ? 'disponible'
        : 'pendiente_confirmacion');
    const restoredStock =
      isSupplier && typeof inv.physicalStockBackup === 'number'
        ? inv.physicalStockBackup
        : prod.stock;
    const matchedCat =
      categories.find((c) => c.id === prod.categoryId) ||
      categories.find((c) => c.name.toLowerCase() === (prod.category || '').toLowerCase());
    const matchedSub =
      matchedCat && (prod.subcategoryId || prod.subcategory)
        ? matchedCat.subcategories.find(
            (s) =>
              (prod.subcategoryId && s.id === prod.subcategoryId) ||
              (prod.subcategory && s.name.toLowerCase() === prod.subcategory.toLowerCase())
          )
        : undefined;

    setHasVariants(prodHasShades);
    setProductFormData({
      name: prod.name,
      shortDescription: prod.shortDescription,
      description: prod.description,
      price: prod.price > 0 ? formatCOPInputString(prod.price) : '',
      originalPrice: prod.originalPrice && prod.originalPrice > 0 ? formatCOPInputString(prod.originalPrice) : '',
      category: matchedCat ? matchedCat.name : prod.category,
      categoryId: matchedCat ? matchedCat.id : prod.categoryId || '',
      subcategory: matchedSub ? matchedSub.name : prod.subcategory || '',
      subcategoryId: matchedSub ? matchedSub.id : prod.subcategoryId || '',
      stock: restoredStock,
      source: inv.source,
      supplierStatus: effectiveSupplierStatus,
      supplierCost:
        inv.supplierCost && inv.supplierCost > 0
          ? formatCOPInputString(inv.supplierCost)
          : '',
      imageUrl: prod.imageUrl,
      galleryImages: Array.isArray(prod.galleryImages) ? [...prod.galleryImages] : [],
      isFeatured: !!prod.isFeatured,
      isRecognizedBrand: linkedValidBrand,
      brandId: linkedValidBrand && prod.brandId ? prod.brandId : '',
      benefits: prod.benefits ? prod.benefits.join('\n') : '',
      ingredients: prod.ingredients || '',
      howToUse: prod.howToUse || '',
      variantType: prod.variantType || 'tono',
      shades: prodHasShades
        ? prod.shades!.map((s) => ({
            ...s,
            available:
              typeof s.available === 'boolean'
                ? s.available
                : isSupplier
                ? true
                : s.stock > 0,
          }))
        : [],
    });
    setIsProductModalOpen(true);
  };

  // 1-Click Quick Templates for Shades
  const handleApplyShadeTemplate = (template: 'rostro' | 'labios' | 'ojos') => {
    const stamp = Date.now().toString(36);
    let templateRows: ProductShade[] = [];

    if (template === 'rostro') {
      templateRows = [
        {
          id: `shade-${stamp}-1`,
          name: '01 Claro Marfil',
          colorHex: '#F3DFC8',
          finish: 'matte',
          hint: 'Piel clara',
          stock: 8,
        },
        {
          id: `shade-${stamp}-2`,
          name: '02 Beige Natural',
          colorHex: '#E5C29F',
          finish: 'matte',
          hint: 'Piel clara a media',
          stock: 8,
        },
        {
          id: `shade-${stamp}-3`,
          name: '03 Trigo Medio',
          colorHex: '#C89B73',
          finish: 'matte',
          hint: 'Piel trigueña',
          stock: 6,
        },
        {
          id: `shade-${stamp}-4`,
          name: 'Traslúcido HD',
          colorHex: '#FAF5F0',
          finish: 'matte',
          hint: 'Se adapta a tu piel',
          stock: 6,
        },
      ];
    } else if (template === 'labios') {
      templateRows = [
        {
          id: `shade-${stamp}-1`,
          name: 'Rosa Dulce',
          colorHex: '#E88CA5',
          finish: 'glossy',
          hint: 'Brillo sutil diario',
          stock: 8,
        },
        {
          id: `shade-${stamp}-2`,
          name: 'Fresa Mágico',
          colorHex: '#D94E6A',
          finish: 'glossy',
          hint: 'Tono rosado fresco',
          stock: 8,
        },
        {
          id: `shade-${stamp}-3`,
          name: 'Cereza Jugosa',
          colorHex: '#A8243B',
          finish: 'glossy',
          hint: 'Rojo translúcido',
          stock: 8,
        },
        {
          id: `shade-${stamp}-4`,
          name: 'Nude Café',
          colorHex: '#A66B5B',
          finish: 'matte',
          hint: 'Elegante y natural',
          stock: 8,
        },
      ];
    } else if (template === 'ojos') {
      templateRows = [
        {
          id: `shade-${stamp}-1`,
          name: 'Negro Intenso',
          colorHex: '#1C191A',
          finish: 'matte',
          hint: 'Mirada profunda',
          stock: 10,
        },
        {
          id: `shade-${stamp}-2`,
          name: 'Café Oscuro (Dark Brown)',
          colorHex: '#4A3228',
          finish: 'matte',
          hint: 'Acabado natural',
          stock: 10,
        },
      ];
    }

    setHasVariants(true);
    setProductFormData((prev) => {
      const nextShades = [...prev.shades, ...templateRows];
      return {
        ...prev,
        variantType: 'tono',
        shades: nextShades,
        stock: computeProductStock(nextShades, prev.stock),
      };
    });
  };

  const handleAddEmptyShadeRow = () => {
    const newRow: ProductShade = {
      id: `shade-${Date.now().toString(36)}-${Math.random().toString(36).substring(2, 5)}`,
      name: '',
      colorHex: '#E88CA5',
      finish: 'matte',
      hint: '',
      stock: 5,
      available: true,
      imageUrl: '',
    };
    setHasVariants(true);
    setProductFormData((prev) => {
      const nextShades = [...prev.shades, newRow];
      return {
        ...prev,
        shades: nextShades,
        stock: computeProductStock(nextShades, prev.stock),
      };
    });
  };

  const handleUpdateShadeRow = (
    shadeId: string,
    updates: Partial<ProductShade>
  ) => {
    setProductFormData((prev) => {
      const nextShades = prev.shades.map((s) =>
        s.id === shadeId ? { ...s, ...updates } : s
      );
      return {
        ...prev,
        shades: nextShades,
        stock: computeProductStock(nextShades, prev.stock),
      };
    });
  };

  const handleRemoveShadeRow = (shadeId: string) => {
    setProductFormData((prev) => {
      const nextShades = prev.shades.filter((s) => s.id !== shadeId);
      return {
        ...prev,
        shades: nextShades,
        stock: computeProductStock(nextShades, prev.stock),
      };
    });
  };

  // Save Product (Create / Update)
  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingProductRef.current || isSavingProduct) return;
    setProductFormError(null);

    if (!productFormData.imageUrl.trim()) {
      setProductFormError('Por favor adjunta una fotografía del producto desde tu dispositivo antes de guardar.');
      return;
    }

    if (productFormData.isRecognizedBrand && !productFormData.brandId) {
      setProductFormError('Selecciona una marca registrada o desactiva el interruptor «¿Es una marca reconocida?».');
      return;
    }

    const benefitsList = productFormData.benefits
      .split('\n')
      .map((b) => b.trim())
      .filter((b) => b.length > 0);

    const isSupplier = productFormData.source === 'la_cosmetics';

    const cleanedShades: ProductShade[] = hasVariants
      ? productFormData.shades
          .filter((s) => s.name.trim().length > 0)
          .map((s) => {
            const shadeObj: ProductShade = {
              id: s.id,
              name: s.name.trim(),
              colorHex: s.colorHex || '#E88CA5',
              finish: s.finish || 'matte',
              stock: isSupplier ? 0 : Math.max(0, Number(s.stock) || 0),
              ...(isSupplier ? { available: s.available !== false } : {}),
            };
            if (s.hint?.trim()) {
              shadeObj.hint = s.hint.trim();
            }
            if (s.imageUrl?.trim()) {
              shadeObj.imageUrl = s.imageUrl.trim();
            }
            return shadeObj;
          })
      : [];

    const finalStock = isSupplier
      ? 0
      : cleanedShades.length > 0
      ? computeProductStock(cleanedShades, productFormData.stock)
      : Math.max(0, Number(productFormData.stock) || 0);

    const numericPrice = parseCOPInteger(productFormData.price);
    const numericOriginalPrice = parseCOPInteger(productFormData.originalPrice);
    const numericSupplierCost = parseCOPInteger(productFormData.supplierCost);

    const inventoryConfig = {
      source: productFormData.source,
      supplierStatus: isSupplier ? productFormData.supplierStatus : undefined,
      supplierCost:
        isSupplier && numericSupplierCost > 0 ? numericSupplierCost : undefined,
    };

    isSavingProductRef.current = true;
    setIsSavingProduct(true);
    try {
      const cleanedGallery = productFormData.galleryImages
        .map((url) => url.trim())
        .filter((url) => url.length > 0 && url !== productFormData.imageUrl.trim())
        .slice(0, 4);

      if (editingProduct) {
        await storeService.updateProduct(
          editingProduct.id,
          {
            name: productFormData.name.trim(),
            shortDescription: productFormData.shortDescription.trim(),
            description: productFormData.description.trim(),
            price: numericPrice,
            originalPrice: numericOriginalPrice > 0 ? numericOriginalPrice : undefined,
            category: productFormData.category,
            categoryId: productFormData.categoryId || undefined,
            subcategory: productFormData.subcategory.trim() || undefined,
            subcategoryId: productFormData.subcategoryId || undefined,
            stock: finalStock,
            imageUrl: productFormData.imageUrl,
            galleryImages: cleanedGallery,
            isFeatured: productFormData.isFeatured,
            isRecognizedBrand: productFormData.isRecognizedBrand,
            brandId: productFormData.isRecognizedBrand ? productFormData.brandId : undefined,
            benefits: benefitsList,
            ingredients: productFormData.ingredients.trim(),
            howToUse: productFormData.howToUse.trim(),
            variantType: productFormData.variantType || 'tono',
            shades: cleanedShades,
          },
          inventoryConfig
        );
        showFeedback(`Producto "${productFormData.name}" actualizado y guardado permanentemente en la base de datos.`);
      } else {
        await storeService.addProduct(
          {
            name: productFormData.name.trim(),
            shortDescription: productFormData.shortDescription.trim(),
            description: productFormData.description.trim(),
            price: numericPrice,
            originalPrice: numericOriginalPrice > 0 ? numericOriginalPrice : undefined,
            category: productFormData.category,
            categoryId: productFormData.categoryId || undefined,
            subcategory: productFormData.subcategory.trim() || undefined,
            subcategoryId: productFormData.subcategoryId || undefined,
            stock: finalStock,
            imageUrl: productFormData.imageUrl,
            galleryImages: cleanedGallery.length > 0 ? cleanedGallery : undefined,
            isFeatured: productFormData.isFeatured,
            isRecognizedBrand: productFormData.isRecognizedBrand,
            brandId: productFormData.isRecognizedBrand ? productFormData.brandId : undefined,
            benefits: benefitsList,
            ingredients: productFormData.ingredients.trim(),
            howToUse: productFormData.howToUse.trim(),
            variantType: productFormData.variantType || 'tono',
            shades: cleanedShades.length > 0 ? cleanedShades : undefined,
          },
          inventoryConfig
        );
        showFeedback(`Producto "${productFormData.name}" creado y guardado permanentemente en la base de datos.`);
      }

      setIsProductModalOpen(false);
      onRefreshData();
    } catch (err) {
      console.error('Error saving product:', err);
      setProductFormError(
        err instanceof Error
          ? err.message
          : 'Ocurrió un problema al guardar en la base de datos. Verifica tu conexión o el tamaño de las fotos e inténtalo de nuevo.'
      );
    } finally {
      isSavingProductRef.current = false;
      setIsSavingProduct(false);
    }
  };

  // Delete product - open confirmation modal
  const handleDeleteProductClick = (productId: string, productName: string) => {
    setProductToDelete({ id: productId, name: productName });
  };

  const handleConfirmDeleteProduct = async () => {
    if (!productToDelete || isDeletingProduct) return;
    setIsDeletingProduct(true);
    try {
      const prodName = productToDelete.name;
      await storeService.deleteProduct(productToDelete.id);
      onRefreshData();
      showFeedback(`Producto "${prodName}" eliminado correctamente del catálogo.`);
      setProductToDelete(null);
    } catch (e) {
      console.error('Error deleting product:', e);
      showFeedback('Ocurrió un error al eliminar el producto. Inténtalo de nuevo.');
    } finally {
      setIsDeletingProduct(false);
    }
  };

  // Delete order - open confirmation modal
  const handleDeleteOrderClick = (orderId: string, customerName: string, total: number) => {
    setOrderToDelete({ id: orderId, customerName, total });
  };

  const handleConfirmDeleteOrder = async () => {
    if (!orderToDelete || isDeletingOrder) return;
    setIsDeletingOrder(true);
    try {
      const targetId = orderToDelete.id;
      const targetCustomer = orderToDelete.customerName;
      await storeService.deleteOrder(targetId);
      onRefreshData();
      if (selectedOrder?.id === targetId) {
        setSelectedOrder(null);
      }
      showFeedback(`Pedido #${targetId} de "${targetCustomer}" eliminado y espacio liberado.`);
      setOrderToDelete(null);
    } catch (e) {
      console.error('Error deleting order:', e);
      showFeedback('Ocurrió un error al eliminar el pedido.');
    } finally {
      setIsDeletingOrder(false);
    }
  };

  // Save Settings
  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSavingSettings(true);
    try {
      const updated = await storeService.saveSettings(settingsForm);
      setSettingsForm({ ...updated });
      onRefreshData();
      setSettingsSavedMessage(true);
      showFeedback('Configuración guardada correctamente en Firebase.', 'success');
      setTimeout(() => setSettingsSavedMessage(false), 3000);
    } catch (err) {
      const firebaseCode = (err as { code?: string })?.code ?? 'unknown';
      const firebaseMessage = err instanceof Error ? err.message : String(err ?? '');
      console.error('Error saving settings:', {
        code: firebaseCode,
        message: firebaseMessage,
        error: err,
      });
      showFeedback(
        err instanceof Error
          ? err.message
          : 'No se pudo guardar la configuración en Firebase. Inténtalo de nuevo.',
        'error'
      );
    } finally {
      setIsSavingSettings(false);
    }
  };

  // Reset demo catalog
  const handleConfirmResetCatalog = async () => {
    setIsResettingCatalog(true);
    try {
      await storeService.resetCatalogToDefault();
      onRefreshData();
      showFeedback('Catálogo restablecido correctamente con los 10 productos oficiales.');
      setShowResetCatalogModal(false);
    } catch (e) {
      console.error('Error resetting catalog:', e);
      showFeedback('No se pudo restablecer el catálogo.');
    } finally {
      setIsResettingCatalog(false);
    }
  };

  const mediaOptimizationStats = React.useMemo(() => {
    let base64ProductImages = 0;
    let base64ShadeImages = 0;
    let base64CategoryImages = 0;
    let base64BrandImages = 0;
    let base64Bytes = 0;

    for (const p of products) {
      if (isBase64DataUrl(p.imageUrl)) {
        base64ProductImages += 1;
        base64Bytes += p.imageUrl.length;
      }
      if (Array.isArray(p.galleryImages)) {
        for (const g of p.galleryImages) {
          if (isBase64DataUrl(g)) {
            base64ProductImages += 1;
            base64Bytes += g.length;
          }
        }
      }
      if (Array.isArray(p.shades)) {
        for (const s of p.shades) {
          if (isBase64DataUrl(s.imageUrl)) {
            base64ShadeImages += 1;
            base64Bytes += s.imageUrl!.length;
          }
        }
      }
    }

    for (const c of categories) {
      if (isBase64DataUrl(c.imageUrl)) {
        base64CategoryImages += 1;
        base64Bytes += c.imageUrl!.length;
      }
      for (const s of c.subcategories || []) {
        if (isBase64DataUrl(s.imageUrl)) {
          base64CategoryImages += 1;
          base64Bytes += s.imageUrl!.length;
        }
      }
    }

    for (const b of brands) {
      if (isBase64DataUrl(b.logoUrl)) {
        base64BrandImages += 1;
        base64Bytes += b.logoUrl.length;
      }
    }

    const heroIsBase64 = isBase64DataUrl(settings.heroImageUrl);
    if (heroIsBase64 && settings.heroImageUrl) {
      base64Bytes += settings.heroImageUrl.length;
    }

    const totalBase64Images =
      base64ProductImages +
      base64ShadeImages +
      base64CategoryImages +
      base64BrandImages +
      (heroIsBase64 ? 1 : 0);

    return {
      base64ProductImages,
      base64ShadeImages,
      base64CategoryImages,
      base64BrandImages,
      heroIsBase64,
      totalBase64Images,
      base64KB: Math.round(base64Bytes / 1024),
      estExtraReadUnitsPerLoad: Math.ceil(base64Bytes / 4096),
      cloudinaryReady: isCloudinaryConfigured(),
    };
  }, [products, categories, brands, settings.heroImageUrl]);

  const formatLastSyncClock = (timestamp: number | undefined): string => {
    if (!timestamp || timestamp <= 0) return '';
    try {
      return new Intl.DateTimeFormat('es-CO', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: true,
      }).format(new Date(timestamp));
    } catch {
      return new Date(timestamp).toLocaleTimeString();
    }
  };

  const ordersLoadStatus = ordersSyncMeta?.status ?? (hasLoadedOrders ? 'loaded' : 'idle');

  const handleLoadOrdersOnly = async () => {
    if ((!onLoadOrdersOnly && !onSyncTab) || isLoadingOrdersOnly || isSyncingCloud || isFullResyncingOrders) {
      return;
    }
    const now = Date.now();
    if (hasLoadedOrders && ordersLoadStatus !== 'stale_error' && now - lastSyncClickAtRef.current < 3000) {
      showFeedback('Espera unos segundos antes de volver a consultar facturas.');
      return;
    }
    lastSyncClickAtRef.current = now;
    setIsLoadingOrdersOnly(true);
    try {
      if (onLoadOrdersOnly) {
        await onLoadOrdersOnly();
      } else if (onSyncTab) {
        await onSyncTab('pedidos');
      }
      const meta = storeService.getOrdersSyncMeta();
      if (meta.status === 'error' || meta.status === 'stale_error') {
        showFeedback(
          meta.errorMessage ||
            'No se pudieron actualizar las facturas en este momento.'
        );
      } else if (meta.lastMode === 'incremental') {
        const parts: string[] = [];
        if (meta.lastDeltaCount > 0) parts.push(`+${meta.lastDeltaCount} cambios`);
        if (meta.lastDeletedCount > 0) parts.push(`-${meta.lastDeletedCount} eliminadas`);
        showFeedback(
          parts.length > 0
            ? `Facturas actualizadas (${parts.join(', ')}, ${meta.totalLoaded} en total).`
            : `Facturas al día (${meta.totalLoaded} cargadas, sin cambios nuevos).`
        );
      } else if (meta.truncated) {
        showFeedback(
          `Se cargaron ${meta.totalLoaded} facturas, pero el listado superó el límite de páginas por consulta.`
        );
      } else {
        showFeedback(`Historial completo cargado (${meta.totalLoaded} facturas).`);
      }
    } catch {
      showFeedback('No se pudieron cargar las facturas en este momento.');
    } finally {
      setIsLoadingOrdersOnly(false);
    }
  };

  const handleFullResyncOrders = async () => {
    if (!onFullResyncOrders || isLoadingOrdersOnly || isSyncingCloud || isFullResyncingOrders) {
      return;
    }
    lastSyncClickAtRef.current = Date.now();
    setIsFullResyncingOrders(true);
    try {
      await onFullResyncOrders();
      const meta = storeService.getOrdersSyncMeta();
      if (meta.status === 'error' || meta.status === 'stale_error') {
        showFeedback(
          meta.errorMessage || 'No se pudo completar la resincronización de facturas.'
        );
      } else if (meta.truncated) {
        showFeedback(
          `Resincronización parcial (${meta.totalLoaded} facturas cargadas; el historial superó el tope de páginas).`
        );
      } else {
        showFeedback(`Resincronización completa finalizada (${meta.totalLoaded} facturas).`);
      }
    } catch {
      showFeedback('No se pudo completar la resincronización de facturas.');
    } finally {
      setIsFullResyncingOrders(false);
    }
  };

  const handleHideOrders = () => {
    setSelectedOrder(null);
    setOrderIntegrityMap({});
    if (onHideOrders) {
      onHideOrders();
    }
    showFeedback('Facturas ocultadas. Modo ahorro de lecturas activo.');
  };

  const handleManualCloudSync = async () => {
    if (isSyncingCloud || isLoadingOrdersOnly || isFullResyncingOrders) return;
    if (activeTab === 'pedidos' || activeTab === 'reportes') {
      await handleLoadOrdersOnly();
      return;
    }
    if (activeTab === 'landings') {
      setLandingsRefreshNonce((n) => n + 1);
      showFeedback('Páginas de oferta actualizadas desde Firebase (0 lecturas de facturas).');
      return;
    }
    const now = Date.now();
    if (now - lastSyncClickAtRef.current < 2500) {
      showFeedback('Actualización reciente en curso. Espera un instante.');
      return;
    }
    lastSyncClickAtRef.current = now;

    if (!onSyncTab && !onSyncFromCloud) return;
    setIsSyncingCloud(true);
    try {
      if (onSyncTab) {
        await onSyncTab(activeTab);
      } else if (onSyncFromCloud) {
        await onSyncFromCloud();
      }
      const labels: Record<Exclude<AdminTabKey, 'pedidos' | 'reportes' | 'landings'>, string> = {
        productos: 'Productos e inventario actualizados desde Firebase (0 lecturas de facturas).',
        categorias: 'Categorías actualizadas desde Firebase (0 lecturas de facturas).',
        marcas: 'Marcas actualizadas desde Firebase (0 lecturas de facturas).',
        configuracion: 'Configuración comercial actualizada desde Firebase (0 lecturas de facturas).',
      };
      showFeedback(labels[activeTab]);
    } catch {
      showFeedback('No se pudo sincronizar esta pestaña en este momento.');
    } finally {
      setIsSyncingCloud(false);
    }
  };

  const handleMigrateToCloudinary = async () => {
    if (isMigratingCloud || !isCloudinaryConfigured()) return;
    setIsMigratingCloud(true);
    setMigrationProgress({ current: 0, total: 1, label: 'Preparando migración...' });
    try {
      const res = await storeService.migrateImagesToCloudinary((progress) => {
        setMigrationProgress(progress);
      });
      onRefreshData();
      if (res.migratedImages > 0) {
        showFeedback(
          `¡Migración completada! ${res.migratedImages} fotos subidas a Cloudinary (${res.savedKB} KB liberados en Firestore${res.failed > 0 ? `, ${res.failed} pendientes` : ''}).`
        );
      } else {
        showFeedback('Todas tus imágenes ya están alojadas fuera de Firestore.');
      }
    } catch (err) {
      showFeedback(
        err instanceof Error ? err.message : 'Ocurrió un error al migrar las imágenes.'
      );
    } finally {
      setIsMigratingCloud(false);
      setMigrationProgress(null);
    }
  };

  // Status helper rendering
  const getStatusBadge = (status: OrderStatus) => {
    switch (status) {
      case 'pendiente':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium bg-amber-50 text-amber-800 border border-amber-200">
            <Clock className="w-3.5 h-3.5 text-amber-600" />
            Pendiente
          </span>
        );
      case 'confirmado':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium bg-[#F7ECEF] text-[#A84B68] border border-[#DEC0CA]/60">
            <CheckCircle className="w-3.5 h-3.5 text-[#A84B68]" />
            Confirmado
          </span>
        );
      case 'preparando':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium bg-[#F3EEF8] text-[#5B3E6D] border border-[#D8C6E8]">
            <Package className="w-3.5 h-3.5 text-[#6D4C82]" />
            Preparando
          </span>
        );
      case 'enviado':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium bg-[#FBF5F7] text-[#592B40] border border-[#DEC0CA]/65">
            <Truck className="w-3.5 h-3.5 text-[#8F3B56]" />
            Enviado
          </span>
        );
      case 'entregado':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium bg-[#E8F3EC] text-[#215B44] border border-[#215B44]/30">
            <CheckCheck className="w-3.5 h-3.5 text-[#215B44]" />
            Entregado
          </span>
        );
    }
  };

  return (
    <div className="min-h-screen bg-[#FCF8FA] text-[#592B40] font-sans pb-16">
      
      {/* Admin Top Navigation */}
      <header className="sticky top-0 z-30 bg-[#FFFDFB] border-b border-[#DEC0CA]/50 px-4 sm:px-8 py-3.5">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-4">
          
          <div className="flex items-center gap-4">
            <button
              onClick={onBackToStore}
              className="p-2 text-[#7A4E63] hover:text-[#A84B68] hover:bg-[#F7ECEF]/50 rounded-xl transition-colors flex items-center gap-1.5 text-xs font-medium"
              title="Volver a la tienda pública"
            >
              <ArrowLeft className="w-4 h-4" />
              <span className="hidden sm:inline">Ver Tienda</span>
            </button>
            <div className="h-4 w-px bg-[#DEC0CA]/55" />
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-full flex items-center justify-center overflow-hidden shrink-0">
                <img
                  src="/assets/aistudio/dulzara_logo_transparent.webp"
                  alt="Dulzara Logo"
                  width={32}
                  height={32}
                  decoding="async"
                  className="w-full h-full object-contain pointer-events-none mix-blend-multiply"
                />
              </div>
              <div>
                <span className="text-lg font-serif-brand font-semibold text-[#592B40]">
                  DULZARA
                </span>
                <span className="ml-2 text-xs text-[#A84B68] font-medium hidden sm:inline">
                  Panel Administrativo
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2.5 sm:gap-3">
            {(onSyncTab || onSyncFromCloud || onLoadOrdersOnly) && (
              <button
                type="button"
                onClick={handleManualCloudSync}
                disabled={isSyncingCloud || isLoadingOrdersOnly || isFullResyncingOrders}
                className="px-2.5 py-2 text-xs font-medium text-[#592B40] hover:text-[#A84B68] hover:bg-[#F7ECEF]/60 rounded-xl transition-colors flex items-center gap-1.5 border border-[#DEC0CA]/80 disabled:opacity-60 cursor-pointer"
                title={
                  activeTab === 'pedidos'
                    ? hasLoadedOrders
                      ? 'Consultar solo facturas nuevas o modificadas (incremental)'
                      : 'Cargar el historial completo de facturas'
                    : 'Actualizar solo la pestaña activa (0 lecturas de facturas)'
                }
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 text-[#A84B68] ${
                    isSyncingCloud || isLoadingOrdersOnly || isFullResyncingOrders
                      ? 'animate-spin'
                      : ''
                  }`}
                />
                <span className="hidden md:inline">
                  {isSyncingCloud || isLoadingOrdersOnly || isFullResyncingOrders
                    ? 'Actualizando...'
                    : activeTab === 'pedidos' && !hasLoadedOrders
                    ? 'Cargar facturas'
                    : 'Actualizar'}
                </span>
              </button>
            )}
            <div className="text-right hidden sm:block">
              <span className="text-xs font-semibold text-[#592B40] block">
                {user.name}
              </span>
              <span className="text-[11px] text-[#7A4E63]">{user.email}</span>
            </div>
            <button
              onClick={onLogout}
              className="p-2 text-xs font-medium text-[#A6203F] hover:bg-[#FDF0F3] rounded-xl transition-colors flex items-center gap-1 border border-[#A6203F]/30"
              title="Cerrar sesión"
            >
              <LogOut className="w-4 h-4" />
              <span className="hidden sm:inline">Salir</span>
            </button>
          </div>

        </div>
      </header>

      {/* Main Container */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 sm:pt-8 space-y-6">
        
        {/* Real KPI Strip — shown only on operational sales tabs (Pedidos / Reportes) */}
        {(activeTab === 'pedidos' || activeTab === 'reportes') && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            
            <div className="p-5 bg-[#FFFDFB] rounded-2xl border border-[#DEC0CA]/60 shadow-xs">
              <div className="flex items-center justify-between text-[#7A4E63] text-xs mb-2">
                <span>Ventas Confirmadas</span>
                <TrendingUp className="w-4 h-4 text-[#215B44]" />
              </div>
              <div className="text-2xl font-bold text-[#592B40] tabular-nums">
                {hasLoadedOrders ? formatCOP(confirmedSalesRevenue) : '—'}
              </div>
              <div className="text-[11px] text-[#7A4E63] mt-1">
                {hasLoadedOrders
                  ? ordersLoadStatus === 'stale_error'
                    ? `${confirmedOrders.length} confirmados (última actualización falló)`
                    : `${confirmedOrders.length} pedidos confirmados/enviados`
                  : ordersLoadStatus === 'error'
                  ? 'Error al consultar facturas'
                  : ordersLoadStatus === 'loading'
                  ? 'Consultando facturas...'
                  : 'Pulsa "Actualizar" para cargar facturas'}
              </div>
            </div>

            <div className="p-5 bg-[#FFFDFB] rounded-2xl border border-[#DEC0CA]/60 shadow-xs">
              <div className="flex items-center justify-between text-[#7A4E63] text-xs mb-2">
                <span>Pedidos por Gestionar</span>
                <Clock className="w-4 h-4 text-amber-600" />
              </div>
              <div className="text-2xl font-bold text-amber-700 tabular-nums">
                {hasLoadedOrders ? pendingOrdersCount : '—'}
              </div>
              <div className="text-[11px] text-[#7A4E63] mt-1">
                {hasLoadedOrders
                  ? `${orders.length} pedidos en servidor`
                  : ordersLoadStatus === 'error'
                  ? 'Reintenta en la pestaña Pedidos'
                  : ordersLoadStatus === 'loading'
                  ? 'Cargando historial...'
                  : 'Modo ahorro de lecturas activo'}
              </div>
            </div>

            <div className="p-5 bg-[#FFFDFB] rounded-2xl border border-[#DEC0CA]/60 shadow-xs">
              <div className="flex items-center justify-between text-[#7A4E63] text-xs mb-2">
                <span>Catálogo Activo</span>
                <Package className="w-4 h-4 text-[#A84B68]" />
              </div>
              <div className="text-2xl font-bold text-[#592B40] tabular-nums">
                {products.length}
              </div>
              <div className="text-[11px] text-[#7A4E63] mt-1 tabular-nums">
                {ownStockProducts.length} nuestro stock · {supplierProducts.length} L.A. Cosmetics
              </div>
            </div>

            <div className="p-5 bg-[#FFFDFB] rounded-2xl border border-[#DEC0CA]/60 shadow-xs">
              <div className="flex items-center justify-between text-[#7A4E63] text-xs mb-2">
                <span>Alertas de Nuestro Stock</span>
                <AlertTriangle className={`w-4 h-4 ${lowStockCount > 0 ? 'text-amber-600' : 'text-[#7A4E63]/55'}`} />
              </div>
              <div className={`text-2xl font-bold tabular-nums ${lowStockCount > 0 ? 'text-amber-700' : 'text-[#592B40]'}`}>
                {lowStockCount}
              </div>
              <div className="text-[11px] text-[#7A4E63] mt-1">
                Stock físico propio con 3 o menos unid.
              </div>
            </div>

          </div>
        )}

        {/* Tab Navigation Controls */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DEC0CA]/50 pb-3">
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 p-1 bg-[#F7ECEF]/50 rounded-xl border border-[#DEC0CA]/50">
            <button
              onClick={() => setActiveTab('pedidos')}
              className={`px-3.5 sm:px-4 py-2 text-xs font-medium rounded-lg transition-all flex items-center gap-2 cursor-pointer ${
                activeTab === 'pedidos'
                  ? 'bg-[#FFFDFB] text-[#592B40] shadow-xs font-semibold'
                  : 'text-[#7A4E63] hover:text-[#592B40]'
              }`}
            >
              <ShoppingBag className="w-4 h-4 text-[#A84B68]" />
              <span>
                {hasLoadedOrders ? `Pedidos Recibidos (${orders.length})` : 'Pedidos Recibidos'}
              </span>
            </button>
            <button
              onClick={() => setActiveTab('reportes')}
              className={`px-3.5 sm:px-4 py-2 text-xs font-medium rounded-lg transition-all flex items-center gap-2 cursor-pointer ${
                activeTab === 'reportes'
                  ? 'bg-[#FFFDFB] text-[#592B40] shadow-xs font-semibold'
                  : 'text-[#7A4E63] hover:text-[#592B40]'
              }`}
            >
              <BarChart3 className="w-4 h-4 text-[#A84B68]" />
              <span>Reportes</span>
            </button>
            <button
              onClick={() => setActiveTab('productos')}
              className={`px-3.5 sm:px-4 py-2 text-xs font-medium rounded-lg transition-all flex items-center gap-2 cursor-pointer ${
                activeTab === 'productos'
                  ? 'bg-[#FFFDFB] text-[#592B40] shadow-xs font-semibold'
                  : 'text-[#7A4E63] hover:text-[#592B40]'
              }`}
            >
              <Layers className="w-4 h-4 text-[#A84B68]" />
              <span>Productos e Inventario ({products.length})</span>
            </button>
            <button
              onClick={() => setActiveTab('categorias')}
              className={`px-3.5 sm:px-4 py-2 text-xs font-medium rounded-lg transition-all flex items-center gap-2 cursor-pointer ${
                activeTab === 'categorias'
                  ? 'bg-[#FFFDFB] text-[#592B40] shadow-xs font-semibold'
                  : 'text-[#7A4E63] hover:text-[#592B40]'
              }`}
            >
              <FolderTree className="w-4 h-4 text-[#A84B68]" />
              <span>Categorías ({categoryOptions.length})</span>
            </button>
            <button
              onClick={() => setActiveTab('marcas')}
              className={`px-3.5 sm:px-4 py-2 text-xs font-medium rounded-lg transition-all flex items-center gap-2 cursor-pointer ${
                activeTab === 'marcas'
                  ? 'bg-[#FFFDFB] text-[#592B40] shadow-xs font-semibold'
                  : 'text-[#7A4E63] hover:text-[#592B40]'
              }`}
            >
              <Tag className="w-4 h-4 text-[#A84B68]" />
              <span>Marcas ({brands.length})</span>
            </button>
            <button
              onClick={() => setActiveTab('landings')}
              className={`px-3.5 sm:px-4 py-2 text-xs font-medium rounded-lg transition-all flex items-center gap-2 cursor-pointer ${
                activeTab === 'landings'
                  ? 'bg-[#FFFDFB] text-[#592B40] shadow-xs font-semibold'
                  : 'text-[#7A4E63] hover:text-[#592B40]'
              }`}
            >
              <Sparkles className="w-4 h-4 text-[#A84B68]" />
              <span>Ofertas /promo</span>
            </button>
            <button
              onClick={() => setActiveTab('configuracion')}
              className={`px-3.5 sm:px-4 py-2 text-xs font-medium rounded-lg transition-all flex items-center gap-2 cursor-pointer ${
                activeTab === 'configuracion'
                  ? 'bg-[#FFFDFB] text-[#592B40] shadow-xs font-semibold'
                  : 'text-[#7A4E63] hover:text-[#592B40]'
              }`}
            >
              <Settings className="w-4 h-4 text-[#A84B68]" />
              <span>Ajustes</span>
            </button>
          </div>

          {activeTab === 'productos' && (
            <button
              onClick={handleOpenCreateProduct}
              className="px-4 py-2 btn-dulzara-primary text-xs font-medium rounded-xl transition-all shadow-xs flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Nuevo Producto</span>
            </button>
          )}

          {activeTab === 'categorias' && (
            <button
              onClick={() => setCategoryCreateTrigger((c) => c + 1)}
              className="px-4 py-2 btn-dulzara-primary text-xs font-medium rounded-xl transition-all shadow-xs flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Nueva Categoría</span>
            </button>
          )}

          {activeTab === 'marcas' && (
            <button
              onClick={() => setBrandCreateTrigger((c) => c + 1)}
              className="px-4 py-2 btn-dulzara-primary text-xs font-medium rounded-xl transition-all shadow-xs flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Nueva Marca</span>
            </button>
          )}
        </div>

        {/* Dynamic Action Feedback Alert */}
        {adminActionFeedback && (
          <div
            role={adminActionFeedback.variant === 'error' ? 'alert' : 'status'}
            className={`p-3 rounded-2xl text-xs font-medium flex items-center justify-between animate-in fade-in duration-200 shadow-xs border ${
              adminActionFeedback.variant === 'error'
                ? 'bg-[#FDF0F3] border-[#A6203F]/35 text-[#8E1B36]'
                : 'bg-[#E8F3EC] border-[#215B44]/30 text-[#215B44]'
            }`}
          >
            <div className="flex items-center gap-2">
              {adminActionFeedback.variant === 'error' ? (
                <AlertTriangle className="w-4 h-4 text-[#A6203F] shrink-0" />
              ) : (
                <CheckCircle className="w-4 h-4 text-[#215B44] shrink-0" />
              )}
              <span>{adminActionFeedback.message}</span>
            </div>
            <button
              type="button"
              onClick={() => setAdminActionFeedback(null)}
              className={`p-0.5 rounded-full ${
                adminActionFeedback.variant === 'error'
                  ? 'text-[#8E1B36] hover:bg-[#A6203F]/10'
                  : 'text-[#215B44] hover:bg-[#215B44]/10'
              }`}
              aria-label="Cerrar aviso"
            >
              ✕
            </button>
          </div>
        )}

        {/* TAB 1: PEDIDOS */}
        {activeTab === 'pedidos' && (
          <div className="space-y-4">
            {serviceAccountHealthy === false && (
              <div
                role="alert"
                className="p-3 rounded-2xl bg-[#FFF6E5] border border-[#C88A2E]/35 text-[#6B4408] text-xs flex items-start gap-2.5"
              >
                <AlertTriangle className="w-4 h-4 text-[#C88A2E] shrink-0 mt-0.5" />
                <span>
                  Pedidos sin cuenta de servicio — configura{' '}
                  <code className="font-mono font-semibold">FIREBASE_SERVICE_ACCOUNT_JSON</code>{' '}
                  en Vercel antes de publicar las nuevas reglas de Firestore.
                </span>
              </div>
            )}
            
            {/* Filter and search bar */}
            <div className="flex flex-col md:flex-row gap-3 justify-between items-stretch md:items-center bg-[#FFFDFB] p-3.5 rounded-2xl border border-[#DEC0CA]/50">
              <div className="relative w-full md:w-72">
                <Search className="w-4 h-4 text-[#7A4E63]/65 absolute left-3 top-2.5" />
                <input
                  type="text"
                  placeholder="Buscar por ID, cliente, ciudad..."
                  value={orderSearchQuery}
                  onChange={(e) => setOrderSearchQuery(e.target.value)}
                  className="w-full pl-9 pr-3 py-1.5 text-xs rounded-xl border border-[#DEC0CA]/55 focus:border-[#A84B68] focus:outline-none"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2.5 w-full md:w-auto">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs text-[#7A4E63] font-medium">Abastecimiento:</span>
                  <select
                    value={orderFulfillmentFilter}
                    onChange={(e) =>
                      setOrderFulfillmentFilter(
                        e.target.value as 'todos' | 'con_proveedor' | 'solo_stock'
                      )
                    }
                    className="text-xs px-2.5 py-1.5 rounded-xl border border-[#DEC0CA]/55 bg-[#FFFDFB] focus:outline-none text-[#592B40]"
                  >
                    <option value="todos">Todos los pedidos</option>
                    <option value="con_proveedor">Con ítems de L.A. Cosmetics</option>
                    <option value="solo_stock">Solo Nuestro stock</option>
                  </select>
                </div>

                <div className="flex items-center gap-1.5">
                  <span className="text-xs text-[#7A4E63] font-medium">Estado:</span>
                  <select
                    value={orderStatusFilter}
                    onChange={(e) => setOrderStatusFilter(e.target.value)}
                    className="text-xs px-2.5 py-1.5 rounded-xl border border-[#DEC0CA]/55 bg-[#FFFDFB] focus:outline-none text-[#592B40]"
                  >
                    <option value="todos">Todos los estados</option>
                    <option value="pendiente">Pendiente</option>
                    <option value="confirmado">Confirmado</option>
                    <option value="preparando">Preparando</option>
                    <option value="enviado">Enviado</option>
                    <option value="entregado">Entregado</option>
                  </select>
                </div>
              </div>
            </div>

            {/* Orders Sync Toolbar (visible only when invoices have been loaded) */}
            {hasLoadedOrders && (
              <div className="flex flex-wrap items-center justify-between gap-2.5 px-3.5 py-2.5 bg-[#FBF5F7] rounded-2xl border border-[#DEC0CA]/50 text-xs">
                <div className="flex flex-wrap items-center gap-2 text-[#7A4E63]">
                  <span className="font-medium text-[#592B40]">
                    {orders.length} {orders.length === 1 ? 'factura en servidor' : 'facturas en servidor'}
                  </span>
                  {ordersSyncMeta?.lastSyncAt ? (
                    <span className="text-[11px] text-[#7A4E63]">
                      · Última actualización: {formatLastSyncClock(ordersSyncMeta.lastSyncAt)}
                    </span>
                  ) : null}
                  {ordersSyncMeta?.lastMode && ordersSyncMeta.lastMode !== 'none' ? (
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-[#F7ECEF] text-[#A84B68] font-medium">
                      {ordersSyncMeta.lastMode === 'incremental'
                        ? 'Actualización incremental'
                        : 'Historial completo'}
                    </span>
                  ) : null}
                  {ordersSyncMeta?.truncated && (
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 font-semibold">
                      Listado parcial (límite de páginas)
                    </span>
                  )}
                  {(ordersSyncMeta?.pendingLocalCount ?? 0) > 0 && (
                    <span
                      className="text-[10px] px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 font-medium"
                      title="Pedidos guardados localmente en este navegador pendientes de subir al servidor; no se suman a las métricas oficiales"
                    >
                      {ordersSyncMeta!.pendingLocalCount} local{ordersSyncMeta!.pendingLocalCount === 1 ? '' : 'es'} pendiente{ordersSyncMeta!.pendingLocalCount === 1 ? '' : 's'} de subir
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {onFullResyncOrders && (
                    <button
                      type="button"
                      onClick={handleFullResyncOrders}
                      disabled={isFullResyncingOrders || isLoadingOrdersOnly || isSyncingCloud}
                      className="px-2.5 py-1.5 text-[11px] font-medium text-[#592B40] hover:text-[#A84B68] hover:bg-[#F7ECEF]/60 rounded-xl border border-[#DEC0CA]/70 transition-colors flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                      title="Volver a descargar todo el historial paginado desde Firebase"
                    >
                      <RotateCcw
                        className={`w-3 h-3 text-[#A84B68] ${
                          isFullResyncingOrders ? 'animate-spin' : ''
                        }`}
                      />
                      <span>
                        {isFullResyncingOrders ? 'Resincronizando...' : 'Resincronizar todo'}
                      </span>
                    </button>
                  )}
                  {onHideOrders && (
                    <button
                      type="button"
                      onClick={handleHideOrders}
                      disabled={isFullResyncingOrders || isLoadingOrdersOnly}
                      className="px-2.5 py-1.5 text-[11px] font-medium text-[#7A4E63] hover:text-[#592B40] hover:bg-[#F7ECEF]/60 rounded-xl border border-[#DEC0CA]/70 transition-colors flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                      title="Ocultar facturas de memoria y volver al modo de 0 lecturas"
                    >
                      <EyeOff className="w-3 h-3" />
                      <span>Ocultar facturas</span>
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Stale-Error Banner: preserve previously loaded invoices while warning about failed refresh */}
            {hasLoadedOrders && ordersLoadStatus === 'stale_error' && (
              <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-amber-950 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold">Mostrando última carga válida (sin perder datos)</p>
                    <p className="text-[11px] text-amber-900/90 mt-0.5">
                      {ordersSyncMeta?.errorMessage ||
                        'La actualización incremental falló temporalmente. Puedes reintentar en unos segundos.'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleLoadOrdersOnly}
                  disabled={isLoadingOrdersOnly || isSyncingCloud}
                  className="px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-semibold transition-colors shrink-0 cursor-pointer disabled:opacity-50"
                >
                  Reintentar actualización
                </button>
              </div>
            )}

            {/* Orders Table */}
            <div className="bg-[#FFFDFB] rounded-2xl border border-[#DEC0CA]/60 overflow-hidden shadow-xs">
              {!hasLoadedOrders && (ordersLoadStatus === 'loading' || isLoadingOrdersOnly) ? (
                <div className="p-10 sm:p-12 text-center space-y-3">
                  <div className="w-12 h-12 mx-auto rounded-full bg-[#F7ECEF]/70 border border-[#DEC0CA]/55 flex items-center justify-center">
                    <Loader2 className="w-5 h-5 text-[#A84B68] animate-spin" />
                  </div>
                  <div className="space-y-1 max-w-md mx-auto">
                    <h3 className="text-sm font-semibold text-[#592B40]">
                      Cargando facturas desde Firebase...
                    </h3>
                    <p className="text-xs text-[#7A4E63]">
                      Descargando el historial paginado oficial.
                    </p>
                  </div>
                </div>
              ) : !hasLoadedOrders && ordersLoadStatus === 'error' ? (
                <div className="p-10 sm:p-12 text-center space-y-4">
                  <div className="w-12 h-12 mx-auto rounded-full bg-[#FDF0F3] border border-[#A6203F]/30 flex items-center justify-center">
                    <AlertTriangle className="w-5 h-5 text-[#A6203F]" />
                  </div>
                  <div className="space-y-1 max-w-md mx-auto">
                    <h3 className="text-sm font-semibold text-[#592B40]">
                      No se pudieron cargar las facturas
                    </h3>
                    <p className="text-xs text-[#A6203F] leading-relaxed">
                      {ordersSyncMeta?.errorMessage ||
                        'Ocurrió un error al consultar Firebase. Esto no significa que existan 0 facturas.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleLoadOrdersOnly}
                    disabled={isLoadingOrdersOnly || isSyncingCloud}
                    className="inline-flex items-center justify-center gap-2 min-h-[42px] px-5 py-2 rounded-full btn-dulzara-primary text-xs font-semibold transition-colors shadow-xs disabled:opacity-60 cursor-pointer"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${
                        isLoadingOrdersOnly || isSyncingCloud ? 'animate-spin' : ''
                      }`}
                    />
                    <span>Reintentar carga de facturas</span>
                  </button>
                </div>
              ) : !hasLoadedOrders ? (
                <div className="p-10 sm:p-12 text-center space-y-4">
                  <div className="w-12 h-12 mx-auto rounded-full bg-[#F7ECEF]/70 border border-[#DEC0CA]/55 flex items-center justify-center">
                    <ShoppingBag className="w-5 h-5 text-[#A84B68]" />
                  </div>
                  <div className="space-y-1 max-w-md mx-auto">
                    <h3 className="text-sm font-semibold text-[#592B40]">
                      Facturas en modo ahorro de lecturas
                    </h3>
                    <p className="text-xs text-[#7A4E63] leading-relaxed">
                      Para ahorrar lecturas de Firebase cuando solo entras a editar productos o ajustes, las facturas se cargan únicamente cuando tú lo decidas.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleLoadOrdersOnly}
                    disabled={isLoadingOrdersOnly || isSyncingCloud}
                    className="inline-flex items-center justify-center gap-2 min-h-[42px] px-5 py-2 rounded-full btn-dulzara-primary text-xs font-semibold transition-colors shadow-xs disabled:opacity-60 cursor-pointer"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${
                        isLoadingOrdersOnly || isSyncingCloud ? 'animate-spin' : ''
                      }`}
                    />
                    <span>
                      {isLoadingOrdersOnly || isSyncingCloud
                        ? 'Cargando facturas...'
                        : 'Cargar facturas ahora'}
                    </span>
                  </button>
                </div>
              ) : orders.length === 0 ? (
                <div className="p-12 text-center text-xs text-[#7A4E63] space-y-2">
                  <p>No hay facturas registradas todavía en el servidor.</p>
                </div>
              ) : filteredOrders.length === 0 ? (
                <div className="p-12 text-center text-xs text-[#7A4E63] space-y-2">
                  <p>No se encontraron pedidos con los filtros seleccionados.</p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#F7ECEF]/50 text-[#592B40] uppercase text-[10px] tracking-wider border-b border-[#DEC0CA]/40 font-semibold">
                      <tr>
                        <th className="py-3.5 px-4">Ref. Pedido</th>
                        <th className="py-3.5 px-4">Fecha</th>
                        <th className="py-3.5 px-4">Cliente / Contacto</th>
                        <th className="py-3.5 px-4">Destino</th>
                        <th className="py-3.5 px-4">Productos y Origen</th>
                        <th className="py-3.5 px-4 text-right">Total</th>
                        <th className="py-3.5 px-4">Estado</th>
                        <th className="py-3.5 px-4 text-center">Acciones</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#DEC0CA]/35">
                      {filteredOrders.map((order) => {
                        const totalUnits = order.items.reduce((s, it) => s + it.quantity, 0);
                        const summary = getOrderSourceSummary(order);
                        const trustStatus = getEffectiveOrderTrustStatus(
                          order,
                          orderIntegrityMap[order.id] ?? storeService.getOrderIntegrityCheck(order.id)
                        );
                        return (
                          <tr key={order.id} className="hover:bg-[#FBF5F7] transition-colors">
                            <td className="py-3.5 px-4 font-mono font-semibold text-[#592B40]">
                              <span className="block">#{order.id}</span>
                              <div className="mt-1 flex flex-wrap items-center gap-1 font-sans">
                                {order.priceMismatch && (
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                                    <AlertTriangle className="w-2.5 h-2.5 text-amber-600" />
                                    Precio ajustado · Revisar
                                  </span>
                                )}
                                {trustStatus === 'tampered' ? (
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-[#FDF0F3] text-[#8C1A35] border border-[#A6203F]/30">
                                    <AlertTriangle className="w-2.5 h-2.5 text-[#A6203F]" />
                                    Firma inválida
                                  </span>
                                ) : trustStatus === 'verified' ? (
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-[#E8F3EC] text-[#215B44] border border-[#215B44]/30">
                                    <ShieldCheck className="w-2.5 h-2.5 text-[#215B44]" />
                                    Firma válida
                                  </span>
                                ) : trustStatus === 'verification_unavailable' ? (
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-orange-50 text-orange-900 border border-orange-200">
                                    <AlertTriangle className="w-2.5 h-2.5 text-orange-600" />
                                    Verificación inaccesible
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-amber-50 text-amber-900 border border-amber-200">
                                    <AlertTriangle className="w-2.5 h-2.5 text-amber-600" />
                                    Sin firma · Revisión manual
                                  </span>
                                )}
                                {order.couponCode && (
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-mono font-semibold bg-[#E8F3EC] text-[#215B44] border border-[#215B44]/25">
                                    Código: {order.couponCode}
                                  </span>
                                )}
                                {(order.attribution?.landingSlug || order.attribution?.utmSource) && (
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-medium bg-[#F7ECEF] text-[#592B40] border border-[#DEC0CA]/60">
                                    Origen:{' '}
                                    {order.attribution.landingSlug
                                      ? `/promo/${order.attribution.landingSlug}`
                                      : order.attribution.utmSource}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="py-3.5 px-4 text-[#7A4E63] whitespace-nowrap">
                              {formatDateCO(order.createdAt)}
                            </td>
                            <td className="py-3.5 px-4">
                              <span className="font-semibold text-[#592B40] block">
                                {order.customer.fullName}
                              </span>
                              <a
                                href={createWhatsAppUrl(
                                  order.customer.phone,
                                  `¡Hola ${order.customer.fullName}! Te escribimos de Dulzara respecto a tu pedido #${order.id}.`
                                )}
                                target="_blank"
                                rel="noreferrer"
                                className="text-[#215B44] hover:underline flex items-center gap-1 mt-0.5"
                              >
                                <MessageCircle className="w-3 h-3" />
                                <span>{order.customer.phone}</span>
                              </a>
                            </td>
                            <td className="py-3.5 px-4 text-[#592B40]/85">
                              <span>{order.customer.city}, {order.customer.department}</span>
                              <span className="text-[11px] text-[#7A4E63] block truncate max-w-xs">
                                {order.customer.address}
                              </span>
                            </td>
                            <td className="py-3.5 px-4 text-[#592B40]">
                              <span className="block font-medium">
                                {order.items.length} ítems ({totalUnits} unid.)
                              </span>
                              <div className="mt-1 flex flex-wrap items-center gap-1">
                                {summary.hasOwn && (
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-medium bg-[#F7ECEF]/70 text-[#592B40] border border-[#DEC0CA]/70 tabular-nums">
                                    <Package className="w-2.5 h-2.5 text-[#A84B68]" />
                                    {summary.hasSupplier
                                      ? `${summary.ownUnits} propio`
                                      : 'Nuestro stock'}
                                  </span>
                                )}
                                {summary.hasSupplier && (
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-[#F3EEF8] text-[#5B3E6D] border border-[#D8C6E8] tabular-nums">
                                    <Building2 className="w-2.5 h-2.5 text-[#6D4C82]" />
                                    {summary.hasOwn
                                      ? `${summary.supplierUnits} L.A. Cosmetics`
                                      : 'Pedir a L.A. Cosmetics'}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="py-3.5 px-4 text-right font-bold tabular-nums text-[#592B40]">
                              <span className="block">{formatCOP(order.total)}</span>
                              {typeof order.discount === 'number' && order.discount > 0 && (
                                <span className="block text-[10.5px] font-semibold text-[#215B44]">
                                  Desc -{formatCOP(order.discount)}
                                </span>
                              )}
                            </td>
                            <td className="py-3.5 px-4">
                              {/* Direct Status Selector */}
                              <select
                                value={order.status}
                                onChange={(e) => handleStatusChange(order.id, e.target.value as OrderStatus)}
                                className="text-xs py-1 px-2 rounded-lg border border-[#DEC0CA]/55 bg-[#FFFDFB] font-medium focus:outline-none"
                              >
                                <option value="pendiente">Pendiente</option>
                                <option value="confirmado">Confirmado</option>
                                <option value="preparando">Preparando</option>
                                <option value="enviado">Enviado</option>
                                <option value="entregado">Entregado</option>
                              </select>
                            </td>
                            <td className="py-3.5 px-4 text-center">
                              <div className="flex items-center justify-center gap-1.5">
                                <button
                                  onClick={() => setSelectedOrder(order)}
                                  className="px-2.5 py-1 text-xs font-medium text-[#A84B68] hover:bg-[#F7ECEF] rounded-lg border border-[#DEC0CA]/55 transition-colors"
                                  title="Ver detalles completos del pedido"
                                >
                                  Ver Detalle
                                </button>
                                <button
                                  onClick={() => handleDeleteOrderClick(order.id, order.customer.fullName, order.total)}
                                  className="p-1.5 text-[#A6203F] hover:text-[#A6203F] hover:bg-[#FDF0F3] rounded-lg border border-[#A6203F]/30 transition-colors"
                                  title="Eliminar pedido y liberar espacio"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

          </div>
        )}

        {/* TAB 2: PRODUCTOS E INVENTARIO */}
        {activeTab === 'productos' && (
          <div className="space-y-4">
            
            {/* Provenance Organization Bar + Search & Category Filters */}
            <div className="bg-[#FFFDFB] p-4 rounded-2xl border border-[#DEC0CA]/60 shadow-2xs space-y-3.5">
              {/* 3-Option Provenance View Switcher with Live Counters */}
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div
                  role="tablist"
                  aria-label="Filtrar inventario por procedencia"
                  className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-[#F7ECEF]/55 border border-[#DEC0CA]/60 w-fit"
                >
                  {(
                    [
                      {
                        id: 'todos',
                        label: 'Todos los productos',
                        count: sourceCounts.todos,
                        icon: Layers,
                      },
                      {
                        id: 'nuestro_stock',
                        label: 'Nuestro stock',
                        count: sourceCounts.nuestro_stock,
                        icon: Package,
                      },
                      {
                        id: 'la_cosmetics',
                        label: 'L.A. Cosmetics',
                        count: sourceCounts.la_cosmetics,
                        icon: Building2,
                      },
                    ] as const
                  ).map((opt) => {
                    const Icon = opt.icon;
                    const isActive = productSourceFilter === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        role="tab"
                        aria-selected={isActive}
                        onClick={() => {
                          setProductSourceFilter(opt.id);
                          if (opt.id !== 'la_cosmetics') {
                            setSupplierStatusFilter('todos');
                          }
                        }}
                        className={`px-3 py-1.5 rounded-lg text-xs transition-all flex items-center gap-1.5 cursor-pointer ${
                          isActive
                            ? 'bg-[#FFFDFB] text-[#592B40] font-semibold shadow-xs'
                            : 'text-[#7A4E63] hover:text-[#592B40] font-medium'
                        }`}
                      >
                        <Icon
                          className={`w-3.5 h-3.5 ${
                            opt.id === 'la_cosmetics'
                              ? 'text-[#6D4C82]'
                              : 'text-[#A84B68]'
                          }`}
                        />
                        <span>{opt.label}</span>
                        <span
                          className={`ml-0.5 px-1.5 py-0.5 rounded-md text-[10.5px] font-bold tabular-nums ${
                            isActive
                              ? opt.id === 'la_cosmetics'
                                ? 'bg-[#F3EEF8] text-[#5B3E6D]'
                                : 'bg-[#F7ECEF] text-[#A84B68]'
                              : 'bg-[#FFFDFB]/75 text-[#7A4E63]'
                          }`}
                        >
                          {opt.count}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* Search + Category + Optional Supplier Availability Filter */}
                <div className="flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-center flex-1 lg:justify-end">
                  <div className="relative w-full sm:w-64">
                    <Search className="w-4 h-4 text-[#7A4E63]/65 absolute left-3 top-2.5" />
                    <input
                      type="text"
                      placeholder="Buscar por nombre o marca..."
                      value={productSearchQuery}
                      onChange={(e) => setProductSearchQuery(e.target.value)}
                      className="w-full pl-9 pr-3 py-1.5 text-xs rounded-xl border border-[#DEC0CA]/55 focus:border-[#A84B68] focus:outline-none"
                    />
                  </div>

                  <select
                    value={productCategoryFilter}
                    onChange={(e) => setProductCategoryFilter(e.target.value)}
                    aria-label="Filtrar por categoría"
                    className="text-xs px-3 py-1.5 rounded-xl border border-[#DEC0CA]/55 bg-[#FFFDFB] focus:outline-none text-[#592B40]"
                  >
                    <option value="todos">Todas las categorías</option>
                    {categoryNamesList.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>

                  {productSourceFilter === 'la_cosmetics' && (
                    <select
                      value={supplierStatusFilter}
                      onChange={(e) =>
                        setSupplierStatusFilter(
                          e.target.value as 'todos' | SupplierAvailabilityStatus
                        )
                      }
                      aria-label="Filtrar por disponibilidad del proveedor"
                      className="text-xs px-3 py-1.5 rounded-xl border border-[#D8C6E8] bg-[#FAF7FD] focus:outline-none text-[#5B3E6D] font-medium"
                    >
                      <option value="todos">Todos los estados prov.</option>
                      <option value="disponible">Disponible</option>
                      <option value="agotado_temporal">Temporalmente agotado</option>
                      <option value="pendiente_confirmacion">Pendiente de confirmación</option>
                    </select>
                  )}
                </div>
              </div>

              {/* Contextual Multi-Select Batch Provenance Toolbar */}
              {selectedProductIds.size > 0 && (
                <div className="pt-3 border-t border-[#DEC0CA]/35 flex flex-col md:flex-row md:items-center justify-between gap-3 animate-in fade-in duration-150">
                  <div className="flex items-center gap-2 text-xs">
                    <span className="inline-flex items-center justify-center w-6 h-6 rounded-lg bg-[#A84B68] text-white font-bold tabular-nums text-[11px]">
                      {selectedProductIds.size}
                    </span>
                    <span className="font-semibold text-[#592B40]">
                      {selectedProductIds.size === 1
                        ? '1 referencia seleccionada'
                        : `${selectedProductIds.size} referencias seleccionadas`}
                    </span>
                    <button
                      type="button"
                      onClick={() => setSelectedProductIds(new Set())}
                      className="text-[11px] text-[#7A4E63] hover:text-[#592B40] inline-flex items-center gap-0.5 ml-1 cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                      <span>Limpiar</span>
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={isBulkUpdatingSource}
                      onClick={() => handleBulkUpdateSource('nuestro_stock')}
                      className="px-3 py-1.5 rounded-xl bg-[#F7ECEF] hover:bg-[#E6C1CC]/40 text-[#592B40] border border-[#DEC0CA]/55 text-xs font-semibold transition-colors inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                    >
                      {isBulkUpdatingSource ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-[#A84B68]" />
                      ) : (
                        <Package className="w-3.5 h-3.5 text-[#A84B68]" />
                      )}
                      <span>Pasar a Nuestro stock</span>
                    </button>

                    <div className="flex items-center gap-1.5 bg-[#FAF7FD] border border-[#D8C6E8] rounded-xl p-1">
                      <select
                        value={bulkSupplierStatusMode}
                        onChange={(e) =>
                          handleBulkSupplierStatusSelectChange(
                            e.target.value as 'auto' | SupplierAvailabilityStatus
                          )
                        }
                        disabled={isBulkUpdatingSource}
                        aria-label="Cambiar disponibilidad de los productos seleccionados"
                        className="text-[11px] px-2 py-1 rounded-lg bg-[#FFFDFB] border border-[#D8C6E8]/70 text-[#5B3E6D] focus:outline-none cursor-pointer disabled:opacity-50"
                      >
                        <option value="auto">Estado: Auto</option>
                        <option value="disponible">Disponible</option>
                        <option value="agotado_temporal">Temp. agotado</option>
                        <option value="pendiente_confirmacion">Pend. confirmación</option>
                      </select>

                      <button
                        type="button"
                        disabled={isBulkUpdatingSource}
                        onClick={() => handleBulkUpdateSource('la_cosmetics')}
                        className="px-3 py-1 rounded-lg bg-[#6D4C82] hover:bg-[#5B3E6D] text-white text-xs font-semibold transition-colors inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                      >
                        {isBulkUpdatingSource ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <ArrowRightLeft className="w-3.5 h-3.5" />
                        )}
                        <span>Pasar a L.A. Cosmetics</span>
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Products Table */}
            <div className="bg-[#FFFDFB] rounded-2xl border border-[#DEC0CA]/60 overflow-hidden shadow-xs">
              {filteredProducts.length === 0 ? (
                <div className="p-12 text-center text-xs text-[#7A4E63] space-y-2">
                  <p>No encontramos productos que coincidan con los filtros actuales.</p>
                  {(productSourceFilter !== 'todos' ||
                    productCategoryFilter !== 'todos' ||
                    productSearchQuery.trim() ||
                    supplierStatusFilter !== 'todos') && (
                    <button
                      type="button"
                      onClick={() => {
                        setProductSourceFilter('todos');
                        setSupplierStatusFilter('todos');
                        setProductCategoryFilter('todos');
                        setProductSearchQuery('');
                      }}
                      className="text-[#A84B68] font-semibold hover:underline cursor-pointer"
                    >
                      Restablecer filtros
                    </button>
                  )}
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#F7ECEF]/50 text-[#592B40] uppercase text-[10px] tracking-wider border-b border-[#DEC0CA]/40 font-semibold">
                      <tr>
                        <th className="py-3.5 pl-4 pr-2 w-10">
                          <button
                            type="button"
                            onClick={toggleSelectAllVisibleProducts}
                            aria-label={
                              allVisibleSelected
                                ? 'Deseleccionar todos los productos visibles'
                                : 'Seleccionar todos los productos visibles'
                            }
                            className="text-[#A84B68] hover:text-[#592B40] transition-colors flex items-center justify-center cursor-pointer"
                          >
                            {allVisibleSelected ? (
                              <CheckSquare className="w-4 h-4" />
                            ) : (
                              <Square className="w-4 h-4 text-[#7A4E63]/65" />
                            )}
                          </button>
                        </th>
                        <th className="py-3.5 px-3">Producto</th>
                        <th className="py-3.5 px-3">Categoría</th>
                        <th className="py-3.5 px-3">Procedencia</th>
                        <th className="py-3.5 px-3 text-right">Precio / Costo</th>
                        <th className="py-3.5 px-3 text-center">Stock / Abastecimiento</th>
                        <th className="py-3.5 px-3 text-center">Estado</th>
                        <th className="py-3.5 px-3 text-center">Acciones</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#DEC0CA]/35">
                      {filteredProducts.map((prod) => {
                        const inv = getProductInv(prod.id);
                        const isSupplier = inv.source === 'la_cosmetics';
                        const supplierStatus: SupplierAvailabilityStatus =
                          inv.supplierStatus ||
                          (prod.catalogAvailability === 'available'
                            ? 'disponible'
                            : 'pendiente_confirmacion');
                        const isLow = !isSupplier && prod.stock <= 3;
                        const isZero = !isSupplier && prod.stock === 0;
                        const isSelected = selectedProductIds.has(prod.id);
                        const hasSupplierCost =
                          isSupplier &&
                          typeof inv.supplierCost === 'number' &&
                          inv.supplierCost > 0;
                        const marginAmount =
                          hasSupplierCost && prod.price > 0
                            ? prod.price - inv.supplierCost!
                            : null;

                        return (
                          <tr
                            key={prod.id}
                            className={`transition-colors ${
                              isSelected
                                ? 'bg-[#FBF5F7]'
                                : 'hover:bg-[#FBF5F7]'
                            }`}
                          >
                            <td className="py-3.5 pl-4 pr-2">
                              <button
                                type="button"
                                onClick={() => toggleProductSelection(prod.id)}
                                aria-label={`Seleccionar ${prod.name}`}
                                className="text-[#A84B68] hover:text-[#592B40] transition-colors flex items-center justify-center cursor-pointer"
                              >
                                {isSelected ? (
                                  <CheckSquare className="w-4 h-4" />
                                ) : (
                                  <Square className="w-4 h-4 text-[#7A4E63]/65" />
                                )}
                              </button>
                            </td>
                            <td className="py-3.5 px-3">
                              <div className="flex items-center gap-3">
                                <div className="w-12 h-12 rounded-xl overflow-hidden shrink-0 bg-[#F7ECEF]/40 border border-[#DEC0CA]/30">
                                  <BeautyImage
                                    src={prod.imageUrl}
                                    alt={prod.name}
                                    category={prod.category}
                                    className="w-full h-full object-cover"
                                  />
                                </div>
                                <div className="min-w-0">
                                  <span className="font-semibold text-[#592B40] block">
                                    {prod.name}
                                  </span>
                                  <span className="text-[11px] text-[#7A4E63] line-clamp-1 max-w-xs">
                                    {prod.shortDescription}
                                  </span>
                                  {prod.shades && prod.shades.length > 0 && (
                                    <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                                      {prod.shades.map((s) => {
                                        const shadeAvail = isCatalogShadeAvailable(prod, s);
                                        return (
                                          <SwatchCircle
                                            key={s.id}
                                            colorHex={s.colorHex}
                                            finish={s.finish}
                                            name={
                                              isSupplier
                                                ? `${s.name} (${shadeAvail ? 'Disponible' : 'Agotado'})`
                                                : `${s.name} (${s.stock} disp.)`
                                            }
                                            stock={s.stock}
                                            isAvailable={shadeAvail}
                                            size="xs"
                                          />
                                        );
                                      })}
                                      <span className="text-[10px] font-medium text-[#A84B68]">
                                        {prod.shades.length} {getVariantLabel(prod.variantType).toLowerCase()}s
                                      </span>
                                    </div>
                                  )}
                                  {prod.galleryImages && prod.galleryImages.length > 0 && (
                                    <span className="inline-flex items-center gap-1 mt-0.5 text-[10px] text-[#7A4E63]">
                                      <ImageIcon className="w-2.5 h-2.5 text-[#A84B68]" />
                                      <span>{1 + prod.galleryImages.length} fotos</span>
                                    </span>
                                  )}
                                </div>
                              </div>
                            </td>
                            <td className="py-3.5 px-3">
                              <span className="text-[11px] uppercase tracking-wider text-[#A84B68] font-medium block">
                                {prod.category}
                              </span>
                              {prod.subcategory && (
                                <span className="text-[11px] text-[#7A4E63] block">
                                  › {prod.subcategory}
                                </span>
                              )}
                              {prod.isRecognizedBrand && prod.brandId && brandById.get(prod.brandId) && (
                                <span className="inline-flex items-center gap-1 mt-1 text-[10.5px] font-medium text-[#592B40]/85 bg-[#FBF5F7] border border-[#DEC0CA]/70 px-2 py-0.5 rounded-md">
                                  <Tag className="w-2.5 h-2.5 text-[#A84B68]" />
                                  <span>{brandById.get(prod.brandId)!.name}</span>
                                </span>
                              )}
                            </td>
                            <td className="py-3.5 px-3 whitespace-nowrap">
                              {isSupplier ? (
                                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-[#F3EEF8] text-[#5B3E6D] border border-[#D8C6E8]">
                                  <Building2 className="w-3 h-3 text-[#6D4C82]" />
                                  <span>L.A. Cosmetics</span>
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-medium bg-[#F7ECEF]/70 text-[#592B40] border border-[#DEC0CA]/55">
                                  <Package className="w-3 h-3 text-[#A84B68]" />
                                  <span>Nuestro stock</span>
                                </span>
                              )}
                            </td>
                            <td className="py-3.5 px-3 text-right tabular-nums whitespace-nowrap">
                              <span className="font-bold text-[#592B40] block">
                                {formatCOP(prod.price)}
                              </span>
                              {hasSupplierCost && (
                                <span
                                  className="text-[10.5px] text-[#5B3E6D]/85 block mt-0.5"
                                  title={
                                    marginAmount !== null
                                      ? `Margen bruto estimado: ${formatCOP(Math.max(0, marginAmount))}`
                                      : undefined
                                  }
                                >
                                  Costo: {formatCOP(inv.supplierCost!)}
                                </span>
                              )}
                            </td>
                            <td className="py-3.5 px-3 text-center">
                              {isSupplier ? (
                                <div className="inline-flex flex-col items-center gap-0.5">
                                  <select
                                    value={supplierStatus}
                                    disabled={updatingStatusProductId === prod.id}
                                    onChange={(e) =>
                                      handleQuickSupplierStatusChange(
                                        prod.id,
                                        e.target.value as SupplierAvailabilityStatus
                                      )
                                    }
                                    aria-label={`Disponibilidad de ${prod.name} con L.A. Cosmetics`}
                                    className={`text-[11px] font-semibold px-2.5 py-1 rounded-lg border focus:outline-none cursor-pointer transition-colors disabled:opacity-50 ${
                                      supplierStatus === 'disponible'
                                        ? 'bg-[#E8F3EC] text-[#215B44] border-[#215B44]/30'
                                        : supplierStatus === 'agotado_temporal'
                                        ? 'bg-[#FDF0F3] text-[#A6203F] border-[#A6203F]/30'
                                        : 'bg-amber-50 text-amber-800 border-amber-200'
                                    }`}
                                  >
                                    <option value="disponible">Disponible</option>
                                    <option value="agotado_temporal">Temp. agotado</option>
                                    <option value="pendiente_confirmacion">Pend. confirmación</option>
                                  </select>
                                  <span className="text-[9.5px] text-[#7A4E63]">
                                    Sin conteo físico
                                  </span>
                                </div>
                              ) : (
                                /* Direct Quick Stock Control (Nuestro stock) */
                                <div className="inline-flex items-center border border-[#DEC0CA]/55 rounded-lg bg-[#FFFDFB] overflow-hidden">
                                  <button
                                    onClick={() => handleQuickStockChange(prod.id, prod.stock, -1)}
                                    className="px-2 py-0.5 text-xs hover:bg-[#F7ECEF] transition-colors cursor-pointer"
                                    title="Reducir stock físico"
                                  >
                                    -
                                  </button>
                                  <span
                                    className={`px-2.5 py-0.5 font-bold tabular-nums min-w-8 text-center ${
                                      isZero ? 'text-[#A6203F]' : isLow ? 'text-amber-700' : 'text-[#592B40]'
                                    }`}
                                  >
                                    {prod.stock}
                                  </span>
                                  <button
                                    onClick={() => handleQuickStockChange(prod.id, prod.stock, 1)}
                                    className="px-2 py-0.5 text-xs hover:bg-[#F7ECEF] transition-colors cursor-pointer"
                                    title="Aumentar stock físico"
                                  >
                                    +
                                  </button>
                                </div>
                              )}
                            </td>
                            <td className="py-3.5 px-3 text-center whitespace-nowrap">
                              {isSupplier ? (
                                supplierStatus === 'disponible' ? (
                                  <div className="inline-flex flex-col items-center">
                                    <span className="text-[#215B44] font-semibold text-[11px]">
                                      Visible en tienda
                                    </span>
                                    <span className="text-[9.5px] text-[#5B3E6D]/75">
                                      Por proveedor
                                    </span>
                                  </div>
                                ) : supplierStatus === 'agotado_temporal' ? (
                                  <div className="inline-flex flex-col items-center">
                                    <span className="text-[#A6203F] font-semibold text-[11px]">
                                      Agotado prov.
                                    </span>
                                    <span className="text-[9.5px] text-[#7A4E63]">
                                      Oculto a clientes
                                    </span>
                                  </div>
                                ) : (
                                  <div className="inline-flex flex-col items-center">
                                    <span className="text-amber-700 font-semibold text-[11px]">
                                      Por confirmar
                                    </span>
                                    <span className="text-[9.5px] text-[#7A4E63]">
                                      Oculto a clientes
                                    </span>
                                  </div>
                                )
                              ) : isZero ? (
                                <div className="inline-flex flex-col items-center">
                                  <span className="text-[#A6203F] font-semibold text-[11px]">Agotado</span>
                                  <span className="text-[9.5px] text-[#7A4E63]">Oculto a clientes</span>
                                </div>
                              ) : isLow ? (
                                <span className="text-amber-700 font-semibold text-[11px]">Bajo ({prod.stock})</span>
                              ) : (
                                <span className="text-[#215B44] font-medium text-[11px]">Normal</span>
                              )}
                            </td>
                            <td className="py-3.5 px-3 text-center">
                              <div className="flex items-center justify-center gap-1.5">
                                <button
                                  onClick={() => handleOpenEditProduct(prod)}
                                  className="p-1.5 text-[#7A4E63] hover:text-[#A84B68] hover:bg-[#F7ECEF] rounded-lg transition-colors cursor-pointer"
                                  title="Editar producto"
                                >
                                  <Edit2 className="w-4 h-4" />
                                </button>
                                <button
                                  onClick={() => handleDeleteProductClick(prod.id, prod.name)}
                                  className="p-1.5 text-[#7A4E63] hover:text-[#A6203F] hover:bg-[#FDF0F3] rounded-lg transition-colors cursor-pointer"
                                  title="Eliminar producto"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

          </div>
        )}

        {/* TAB 3: CATEGORÍAS Y SUBCATEGORÍAS */}
        {activeTab === 'categorias' && (
          <AdminCategoriesTab
            categories={categoryOptions}
            products={products}
            externalCreateTrigger={categoryCreateTrigger}
          />
        )}

        {/* TAB 4: MARCAS */}
        {activeTab === 'marcas' && (
          <AdminBrandsTab
            brands={brands}
            products={products}
            categories={categoryOptions}
            onRefreshData={onRefreshData}
            onShowFeedback={showFeedback}
            externalCreateTrigger={brandCreateTrigger}
          />
        )}

        {/* TAB: REPORTES DE VENTAS */}
        {activeTab === 'reportes' && (
          <Suspense
            fallback={
              <div className="py-12 text-center text-xs text-[#7A4E63]">Cargando reportes...</div>
            }
          >
            <AdminReportsTab
              orders={orders}
              hasLoadedOrders={hasLoadedOrders}
              onLoadOrders={handleLoadOrdersOnly}
              onShowFeedback={(msg) => showFeedback(msg)}
            />
          </Suspense>
        )}

        {/* TAB: LANDING PAGES /PROMO */}
        {activeTab === 'landings' && (
          <Suspense
            fallback={
              <div className="py-12 text-center text-xs text-[#7A4E63]">Cargando páginas de oferta...</div>
            }
          >
            <AdminLandingsTab
              products={products}
              freeShippingThreshold={settings.freeShippingThreshold}
              refreshNonce={landingsRefreshNonce}
              onShowFeedback={(msg, variant) => showFeedback(msg, variant)}
            />
          </Suspense>
        )}

        {/* TAB 4: AJUSTES DE LA TIENDA */}
        {activeTab === 'configuracion' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">

            {/* BLOQUE: Personalización de Portada (Hero) */}
            <div className="lg:col-span-12 bg-[#FFFDFB] p-6 sm:p-7 rounded-3xl border border-[#DEC0CA]/70 shadow-xs space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-[#DEC0CA]/35 gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-full bg-[#F7ECEF] border border-[#DEC0CA]/55 flex items-center justify-center text-[#A84B68]">
                    <Sparkles className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-serif-brand font-semibold text-[#592B40]">
                      Personalización de Portada (Hero)
                    </h3>
                    <p className="text-xs text-[#7A4E63]">
                      Cambia la fotografía principal, títulos, lema y textos de la tienda sin tocar código
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleRestoreHeroDefaults}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-full border border-[#DEC0CA]/55 text-[#592B40] hover:bg-[#F7ECEF] transition-colors"
                  >
                    <RotateCcw className="w-3.5 h-3.5 text-[#A84B68]" />
                    <span>Restaurar valores por defecto</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveSettings}
                    disabled={isSavingSettings}
                    className="py-1.5 px-4 btn-dulzara-primary text-xs font-semibold rounded-full transition-all shadow-xs flex items-center gap-1.5 disabled:opacity-50"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{isSavingSettings ? 'Guardando...' : 'Guardar Portada'}</span>
                  </button>
                </div>
              </div>

              {/* Grid with 2 columns: Image manager & Texts */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                
                {/* Column 1: Image Uploader & Live Preview */}
                <div className="lg:col-span-5 space-y-3.5">
                  <label className="block text-xs font-semibold text-[#592B40]">
                    Fotografía o Banner Principal del Hero
                  </label>

                  {/* Visual Preview */}
                  <div className="relative rounded-2xl overflow-hidden border-2 border-[#DEC0CA]/50 bg-[#F7ECEF]/30 h-52 sm:h-60 flex items-center justify-center group shadow-xs">
                    {settingsForm.heroImageUrl ? (
                      <img
                        src={settingsForm.heroImageUrl}
                        alt="Vista previa portada"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="text-center p-4 text-[#7A4E63] text-xs">
                        <ImageIcon className="w-8 h-8 mx-auto mb-1 text-[#A84B68]/60" />
                        <span>Sin imagen cargada</span>
                      </div>
                    )}
                    
                    {/* Badge preview overlay */}
                    {settingsForm.heroBadgeText?.trim() !== '.' && (
                      <div
                        className={`absolute bottom-2.5 left-2.5 bg-[#FFFDFB]/95 backdrop-blur-md rounded-full ${
                          settingsForm.heroBadgeText?.trim() ? 'px-3 py-1 gap-1' : 'p-1.5'
                        } border border-[#DEC0CA]/55 shadow-xs text-[11px] font-medium text-[#592B40] flex items-center`}
                      >
                        <Heart className="w-3 h-3 text-[#A84B68] fill-[#A84B68]" />
                        {settingsForm.heroBadgeText?.trim() ? (
                          <span>{settingsForm.heroBadgeText.trim()}</span>
                        ) : null}
                      </div>
                    )}

                    {isCompressingHeroImage && (
                      <div className="absolute inset-0 bg-[#592B40]/45 backdrop-blur-xs flex flex-col items-center justify-center text-white text-xs font-medium gap-2">
                        <Loader2 className="w-6 h-6 animate-spin text-[#F7ECEF]" />
                        <span>Optimizando imagen con Canvas...</span>
                      </div>
                    )}
                  </div>

                  {/* Upload Controls */}
                  <div className="space-y-2">
                    <div className="flex items-center gap-2">
                      <label
                        htmlFor="hero-file-upload"
                        className="flex-1 cursor-pointer py-2 px-3 bg-[#F7ECEF] hover:bg-[#E6C1CC]/40 border border-[#DEC0CA]/55 rounded-xl text-xs font-semibold text-[#592B40] text-center flex items-center justify-center gap-2 transition-colors"
                      >
                        <Upload className="w-3.5 h-3.5 text-[#A84B68]" />
                        <span>Subir desde computador o celular</span>
                      </label>
                      <input
                        id="hero-file-upload"
                        type="file"
                        accept="image/*"
                        onChange={handleHeroFileUpload}
                        className="hidden"
                      />
                    </div>
                    <p className="text-[10px] text-[#7A4E63]">
                      ✓ Se optimiza automáticamente desde tu dispositivo y queda guardada en la base de datos.
                    </p>
                  </div>
                </div>

                {/* Column 2: Text Editors */}
                <div className="lg:col-span-7 space-y-3.5 text-xs">
                  <div>
                    <label className="block font-semibold text-[#592B40] mb-1">
                      Etiqueta Superior (Kicker)
                    </label>
                    <input
                      type="text"
                      value={settingsForm.heroKicker || ''}
                      onChange={(e) =>
                        setSettingsForm({ ...settingsForm, heroKicker: e.target.value })
                      }
                      placeholder="✦ BIENVENIDA A TU LUGAR FELIZ"
                      className="w-full px-3.5 py-2 rounded-xl border border-[#DEC0CA]/55 focus:border-[#A84B68] focus:outline-none"
                    />
                    <span className="text-[10px] text-[#7A4E63] mt-0.5 block">
                      Aparece en la píldora delicada sobre el título principal.
                    </span>
                  </div>

                  <div>
                    <label className="block font-semibold text-[#592B40] mb-1">
                      Título Principal (H1)
                    </label>
                    <input
                      type="text"
                      value={settingsForm.heroTitle || ''}
                      onChange={(e) =>
                        setSettingsForm({ ...settingsForm, heroTitle: e.target.value })
                      }
                      placeholder="Brilla a tu manera, nosotros ponemos la magia."
                      className="w-full px-3.5 py-2 rounded-xl border border-[#DEC0CA]/55 focus:border-[#A84B68] focus:outline-none font-medium"
                    />
                    <span className="text-[10px] text-[#7A4E63] mt-0.5 block">
                      Las palabras 'ponemos la magia' reciben automáticamente acento de color (#A84B68) e itálica.
                    </span>
                  </div>

                  <div>
                    <label className="block font-semibold text-[#592B40] mb-1">
                      Subtítulo Descriptivo
                    </label>
                    <textarea
                      rows={2}
                      value={settingsForm.heroSubtitle || ''}
                      onChange={(e) =>
                        setSettingsForm({ ...settingsForm, heroSubtitle: e.target.value })
                      }
                      placeholder="Maquillaje y cuidado personal elegido con amor para resaltar lo linda que eres. Arma tu bolsita a tu ritmo y pide fácil por WhatsApp."
                      className="w-full px-3.5 py-2 rounded-xl border border-[#DEC0CA]/55 focus:border-[#A84B68] focus:outline-none resize-none leading-relaxed"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-2">
                      <label className="flex items-center gap-2 font-semibold text-[#592B40] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={settingsForm.heroBadgeText?.trim() !== '.'}
                          onChange={(e) =>
                            setSettingsForm({
                              ...settingsForm,
                              heroBadgeText: e.target.checked ? 'Hecho con amor para ti 💕' : '.',
                            })
                          }
                          className="accent-[#A84B68]"
                        />
                        <span>Mostrar etiqueta flotante sobre la foto</span>
                      </label>
                      {settingsForm.heroBadgeText?.trim() !== '.' && (
                        <>
                          <input
                            type="text"
                            value={settingsForm.heroBadgeText ?? ''}
                            onChange={(e) =>
                              setSettingsForm({ ...settingsForm, heroBadgeText: e.target.value })
                            }
                            placeholder="Ej: Hecho con amor para ti 💕"
                            className="w-full px-3.5 py-2 rounded-xl border border-[#DEC0CA]/55 focus:border-[#A84B68] focus:outline-none"
                          />
                          <p className="text-[11px] text-[#7A4E63]">
                            Déjalo vacío si prefieres mostrar solo el corazón sobre la foto.
                          </p>
                        </>
                      )}
                    </div>

                    <div>
                      <label className="block font-semibold text-[#592B40] mb-1">
                        Texto del Botón Principal (CTA)
                      </label>
                      <input
                        type="text"
                        value={settingsForm.heroButtonText || ''}
                        onChange={(e) =>
                          setSettingsForm({ ...settingsForm, heroButtonText: e.target.value })
                        }
                        placeholder="Ver catálogo de productos"
                        className="w-full px-3.5 py-2 rounded-xl border border-[#DEC0CA]/55 focus:border-[#A84B68] focus:outline-none"
                      />
                    </div>
                  </div>
                </div>

              </div>
            </div>

            {/* Store Settings Form */}
            <div className="lg:col-span-7 bg-[#FFFDFB] p-6 rounded-3xl border border-[#DEC0CA]/60 shadow-xs space-y-5">
              <div className="flex items-center justify-between border-b border-[#DEC0CA]/35 pb-4">
                <div>
                  <h3 className="text-base font-serif-brand font-semibold text-[#592B40]">
                    Parámetros de la Tienda
                  </h3>
                  <p className="text-xs text-[#7A4E63]">
                    Control de línea de WhatsApp y tarifas de domicilio en Barranquilla y Soledad
                  </p>
                </div>
                {settingsSavedMessage && (
                  <span className="text-xs text-[#215B44] font-medium bg-[#E8F3EC] px-2.5 py-1 rounded-md">
                    ¡Cambios guardados!
                  </span>
                )}
              </div>

              <form onSubmit={handleSaveSettings} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-[#592B40] mb-1">
                    Número de WhatsApp para recibir pedidos (con indicativo de país 57)
                  </label>
                  <div className="relative">
                    <span className="absolute left-3.5 top-2.5 text-xs text-[#7A4E63] font-medium">
                      +
                    </span>
                    <input
                      type="text"
                      required
                      value={settingsForm.whatsappNumber}
                      onChange={(e) =>
                        setSettingsForm({ ...settingsForm, whatsappNumber: e.target.value })
                      }
                      placeholder="573124567890"
                      className="w-full pl-7 pr-3.5 py-2.5 text-sm rounded-xl border border-[#DEC0CA]/55 focus:border-[#A84B68] focus:outline-none"
                    />
                  </div>
                  <p className="text-[11px] text-[#7A4E63] mt-1">
                    Este es el número al que el botón "FINALIZAR PEDIDO POR WHATSAPP" enviará el mensaje del cliente.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-[#592B40] mb-1">
                      Costo de Envío a Barranquilla ($)
                    </label>
                    <input
                      type="number"
                      required
                      min={0}
                      step={500}
                      value={settingsForm.barranquillaShippingCost}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        setSettingsForm({
                          ...settingsForm,
                          barranquillaShippingCost: val,
                          standardShippingCost: val,
                        });
                      }}
                      className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[#DEC0CA]/55 focus:border-[#A84B68] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#592B40] mb-1">
                      Costo de Envío a Soledad ($)
                    </label>
                    <input
                      type="number"
                      required
                      min={0}
                      step={500}
                      value={settingsForm.soledadShippingCost}
                      onChange={(e) =>
                        setSettingsForm({
                          ...settingsForm,
                          soledadShippingCost: Number(e.target.value),
                        })
                      }
                      className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[#DEC0CA]/55 focus:border-[#A84B68] focus:outline-none"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-[#592B40] mb-1">
                      Monto mínimo para Envío Gratis en ambas ciudades ($)
                    </label>
                    <input
                      type="number"
                      required
                      min={0}
                      step={1000}
                      value={settingsForm.freeShippingThreshold}
                      onChange={(e) =>
                        setSettingsForm({
                          ...settingsForm,
                          freeShippingThreshold: Number(e.target.value),
                        })
                      }
                      className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[#DEC0CA]/55 focus:border-[#A84B68] focus:outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-[#592B40] mb-1">
                      Instagram Oficial
                    </label>
                    <input
                      type="text"
                      value={settingsForm.instagramHandle}
                      onChange={(e) =>
                        setSettingsForm({ ...settingsForm, instagramHandle: e.target.value })
                      }
                      placeholder="@dulzara_bq"
                      className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[#DEC0CA]/55 focus:border-[#A84B68] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#592B40] mb-1">
                      Ciudad de Despacho
                    </label>
                    <input
                      type="text"
                      value={settingsForm.cityOrigin}
                      onChange={(e) =>
                        setSettingsForm({ ...settingsForm, cityOrigin: e.target.value })
                      }
                      placeholder="Barranquilla Atlántico, Colombia"
                      className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[#DEC0CA]/55 focus:border-[#A84B68] focus:outline-none"
                    />
                  </div>
                </div>

                <div className="pt-2">
                  <button
                    type="submit"
                    disabled={isSavingSettings}
                    className="py-2.5 px-6 btn-dulzara-primary text-xs font-semibold rounded-full transition-all shadow-xs flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                  >
                    <Save className="w-4 h-4" />
                    <span>{isSavingSettings ? 'Guardando...' : 'Guardar Configuración'}</span>
                  </button>
                </div>
              </form>

              <div className="pt-4 border-t border-[#DEC0CA]/40 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px] text-[#7A4E63]">
                <span>Zona avanzada: reemplazar el catálogo por los datos de demostración.</span>
                <button
                  type="button"
                  onClick={() => setShowResetCatalogModal(true)}
                  className="text-xs text-[#A6203F] hover:underline inline-flex items-center gap-1 self-start sm:self-auto cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Restablecer catálogo demo</span>
                </button>
              </div>
            </div>

            {/* Firebase & Cloud Architecture Compliance Card */}
            <div className="lg:col-span-5 bg-[#FFFDFB] p-6 rounded-3xl border border-[#DEC0CA]/60 shadow-xs space-y-4">
              <div className="flex items-center gap-2.5 text-[#A84B68] font-semibold text-sm">
                <Database className="w-5 h-5" />
                <span>Arquitectura $0 COP & Firebase</span>
              </div>

              <div className="p-3.5 bg-[#E8F3EC] border border-[#215B44]/30 rounded-2xl text-xs text-[#215B44] space-y-1">
                <strong>Cumplimiento de Presupuesto ($0 COP):</strong>
                <p>
                  El backend usa funciones ligeras en Vercel y Firestore (Starter Tier / gratuito) sin activar Google Cloud Billing, cargando facturas únicamente bajo demanda.
                </p>
              </div>

              <div className="text-xs text-[#592B40]/85 space-y-2">
                <h4 className="font-semibold text-[#592B40]">Esquema Firestore protegido:</h4>
                <ul className="list-disc pl-4 space-y-1">
                  <li><code>/products/{'{id}'}</code>: Lectura pública sin exponer procedencia ni costos; escritura exclusiva de administradores.</li>
                  <li><code>/product_inventory/{'{id}'}</code>: Colección privada administrativa para procedencia (Nuestro stock / L.A. Cosmetics), disponibilidad de abastecimiento y costo de adquisición.</li>
                  <li><code>/categories/{'{id}'}</code>: Categorías, subcategorías, orden e imágenes con lectura pública y escritura exclusiva de administradores.</li>
                  <li><code>/brands/{'{id}'}</code>: Marcas reconocidas con lectura pública para clientes/SEO y escritura exclusiva de administradores.</li>
                  <li><code>/orders/{'{id}'}</code>: Creación validada exclusivamente por servidor (<code>/api/orders</code>); lectura, gestión y borrado restringidos únicamente a administradores.</li>
                  <li><code>/settings/store</code>: Parámetros públicos y tiempos estimados de entrega con escritura exclusiva de administradores.</li>
                </ul>
              </div>

              <div className="p-3.5 bg-[#F7ECEF]/50 border border-[#DEC0CA]/50 rounded-2xl text-xs text-[#592B40]/85 space-y-1">
                <span className="font-semibold text-[#592B40] block">Aislamiento de inventario activo:</span>
                <p className="text-[11px] font-mono bg-[#FFFDFB] p-2 rounded-lg border border-[#DEC0CA]/40 overflow-x-auto">
                  match /product_inventory/{'{productId}'} {'{'}<br />
                  &nbsp;&nbsp;allow read, write: if isAdmin();<br />
                  {'}'}
                </p>
              </div>
            </div>

            {/* Optimización de Lecturas Firestore & Alojamiento de Imágenes (Cloudinary) */}
            <div className="lg:col-span-12 bg-[#FFFDFB] p-6 sm:p-7 rounded-3xl border border-[#DEC0CA]/70 shadow-xs space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#DEC0CA]/35">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-full bg-[#F7ECEF] border border-[#DEC0CA]/55 flex items-center justify-center text-[#A84B68]">
                    <CloudUpload className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-serif-brand font-semibold text-[#592B40]">
                      Optimización de Lecturas & Imágenes en la Nube
                    </h3>
                    <p className="text-xs text-[#7A4E63]">
                      Reduce hasta 8× el consumo de unidades de lectura de Firestore sacando imágenes Base64 de la base de datos
                    </p>
                  </div>
                </div>
                <span
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold border self-start sm:self-auto ${
                    mediaOptimizationStats.cloudinaryReady
                      ? 'bg-[#E8F3EC] text-[#215B44] border-[#215B44]/30'
                      : 'bg-amber-50 text-amber-800 border-amber-200'
                  }`}
                >
                  <span
                    className={`w-2 h-2 rounded-full ${
                      mediaOptimizationStats.cloudinaryReady ? 'bg-[#215B44]' : 'bg-amber-500'
                    }`}
                  />
                  {mediaOptimizationStats.cloudinaryReady
                    ? 'Cloudinary conectado'
                    : 'Cloudinary pendiente de conectar'}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div className="p-3.5 rounded-2xl bg-[#FBF5F7] border border-[#DEC0CA]/60">
                  <span className="text-[#7A4E63] block">Imágenes Base64 pendientes</span>
                  <strong className="text-lg font-semibold text-[#592B40] tabular-nums">
                    {mediaOptimizationStats.totalBase64Images}
                  </strong>
                </div>
                <div className="p-3.5 rounded-2xl bg-[#FBF5F7] border border-[#DEC0CA]/60">
                  <span className="text-[#7A4E63] block">Peso en fotos Base64</span>
                  <strong className="text-lg font-semibold text-[#592B40] tabular-nums">
                    {mediaOptimizationStats.base64KB.toLocaleString('es-CO')} KB
                  </strong>
                </div>
                <div className="p-3.5 rounded-2xl bg-[#FBF5F7] border border-[#DEC0CA]/60">
                  <span className="text-[#7A4E63] block">Lecturas extra por recarga</span>
                  <strong className="text-lg font-semibold text-[#A84B68] tabular-nums">
                    ~{mediaOptimizationStats.estExtraReadUnitsPerLoad}
                  </strong>
                </div>
              </div>

              {migrationProgress && (
                <div className="p-4 rounded-2xl bg-[#F7ECEF]/55 border border-[#DEC0CA]/55 space-y-2">
                  <div className="flex items-center justify-between text-xs font-medium text-[#592B40]">
                    <span className="truncate pr-3">{migrationProgress.label}</span>
                    <span className="tabular-nums shrink-0">
                      {migrationProgress.current} / {migrationProgress.total}
                    </span>
                  </div>
                  <div className="w-full h-2 rounded-full bg-[#FFFDFB] overflow-hidden">
                    <div
                      className="h-full bg-[#A84B68] transition-all duration-300"
                      style={{
                        width: `${Math.min(
                          100,
                          Math.round(
                            (migrationProgress.current / Math.max(1, migrationProgress.total)) * 100
                          )
                        )}%`,
                      }}
                    />
                  </div>
                </div>
              )}

              <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-3">
                <button
                  type="button"
                  onClick={handleMigrateToCloudinary}
                  disabled={
                    isMigratingCloud ||
                    !mediaOptimizationStats.cloudinaryReady ||
                    mediaOptimizationStats.totalBase64Images === 0
                  }
                  className="px-5 py-2.5 rounded-full btn-dulzara-primary text-xs font-semibold transition-all shadow-xs flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
                >
                  {isMigratingCloud ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <CloudUpload className="w-4 h-4" />
                  )}
                  <span>
                    {isMigratingCloud
                      ? 'Migrando fotos a Cloudinary...'
                      : mediaOptimizationStats.totalBase64Images === 0
                      ? 'Todas las fotos ya están en Cloudinary ✓'
                      : 'Migrar fotos pendientes a Cloudinary (sin borrar nada)'}
                  </span>
                </button>
              </div>

              {!mediaOptimizationStats.cloudinaryReady && (
                <p className="text-[11px] text-[#7A4E63] leading-relaxed">
                  Para activar la subida y migración automática a Cloudinary (gratis hasta 25 GB/mes), agrega tus variables públicas{' '}
                  <code className="px-1.5 py-0.5 rounded bg-[#F7ECEF]/70 text-[#592B40]">VITE_CLOUDINARY_CLOUD_NAME</code> y{' '}
                  <code className="px-1.5 py-0.5 rounded bg-[#F7ECEF]/70 text-[#592B40]">VITE_CLOUDINARY_UPLOAD_PRESET</code> en Vercel y vuelve a desplegar.
                </p>
              )}
            </div>

          </div>
        )}

      </div>

      {/* Selected Order Detailed Drawer / Modal */}
      {selectedOrder && (
        <div className="fixed inset-0 z-50 overflow-hidden bg-[#592B40]/45 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div
            className="fixed inset-0"
            onClick={() => {
              setSelectedOrder(null);
              setTamperedOverrideTarget(null);
              setTamperedOverrideReason('');
            }}
          />
          <div className="relative w-full max-w-xl bg-[#FFFDFB] rounded-3xl shadow-2xl overflow-hidden border border-[#DEC0CA]/55 z-10 max-h-[90dvh] flex flex-col">
            
            <div className="p-4 sm:p-5 border-b border-[#DEC0CA]/35 bg-[#FBF5F7] flex items-center justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <span className="text-[11px] uppercase tracking-wider text-[#A84B68] font-semibold">
                  Detalle del Pedido
                </span>
                <h3 className="text-lg font-serif-brand font-semibold text-[#592B40] truncate">
                  #{selectedOrder.id}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelectedOrder(null);
                  setTamperedOverrideTarget(null);
                  setTamperedOverrideReason('');
                }}
                aria-label="Cerrar detalle del pedido"
                className="p-1.5 text-[#7A4E63] hover:text-[#592B40] hover:bg-[#F7ECEF] rounded-full cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto p-5 sm:p-6 space-y-5 text-xs">
              
              {/* Status and Actions */}
              <div className="p-4 rounded-2xl bg-[#F7ECEF]/50 border border-[#DEC0CA]/50 flex items-center justify-between">
                <div>
                  <span className="text-[#7A4E63] block mb-1">Estado del pedido:</span>
                  {getStatusBadge(selectedOrder.status)}
                </div>
                <div className="flex items-center gap-2">
                  <select
                    value={selectedOrder.status}
                    onChange={(e) =>
                      handleStatusChange(selectedOrder.id, e.target.value as OrderStatus)
                    }
                    className="py-1.5 px-3 rounded-xl border border-[#DEC0CA]/55 bg-[#FFFDFB] font-medium text-xs focus:outline-none"
                  >
                    <option value="pendiente">Pendiente</option>
                    <option value="confirmado">Confirmado</option>
                    <option value="preparando">Preparando</option>
                    <option value="enviado">Enviado</option>
                    <option value="entregado">Entregado</option>
                  </select>
                </div>
              </div>

              {/* Price Mismatch & Integrity Review Banner */}
              {(() => {
                const selectedIntegrityCheck =
                  orderIntegrityMap[selectedOrder.id] ??
                  storeService.getOrderIntegrityCheck(selectedOrder.id);
                const selectedTrustStatus = getEffectiveOrderTrustStatus(
                  selectedOrder,
                  selectedIntegrityCheck
                );
                const needsWarning =
                  selectedOrder.priceMismatch ||
                  selectedTrustStatus !== 'verified' ||
                  Boolean(selectedOrder.statusNotes);

                if (!needsWarning) {
                  return (
                    <div className="p-3 rounded-2xl bg-[#E8F3EC] border border-[#215B44]/30 text-[#215B44] flex items-center gap-2 text-[11px]">
                      <ShieldCheck className="w-4 h-4 text-[#215B44] shrink-0" />
                      <span>
                        Pedido verificado criptográficamente por el servidor (precios y totales íntegros).
                      </span>
                    </div>
                  );
                }

                const isTampered = selectedTrustStatus === 'tampered';
                const isVerificationUnavailable =
                  selectedTrustStatus === 'verification_unavailable';
                const requiresExplicitOverride = isTampered || isVerificationUnavailable;
                return (
                  <div
                    className={`p-3.5 rounded-2xl border space-y-1 ${
                      isTampered
                        ? 'bg-[#FDF0F3] border-[#A6203F]/30 text-[#592B40]'
                        : isVerificationUnavailable
                        ? 'bg-orange-50 border-orange-200 text-orange-950'
                        : 'bg-amber-50 border-amber-200 text-amber-950'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 font-semibold text-xs">
                      <AlertTriangle
                        className={`w-3.5 h-3.5 shrink-0 ${
                          isTampered
                            ? 'text-[#A6203F]'
                            : isVerificationUnavailable
                            ? 'text-orange-600'
                            : 'text-amber-600'
                        }`}
                      />
                      <span>
                        {isTampered
                          ? 'Alerta de integridad: firma inválida — requiere revisión manual estricta'
                          : isVerificationUnavailable
                          ? 'Verificación temporalmente inaccesible — requiere revisión manual explícita'
                          : selectedOrder.priceMismatch
                          ? 'Discrepancia de precio detectada — revisar antes de confirmar'
                          : selectedTrustStatus === 'pending_manual_review'
                          ? 'Firma ausente (pedido legacy o sin firma del servidor) — revisión manual'
                          : 'Notas de validación del pedido'}
                      </span>
                    </div>
                    {selectedOrder.priceMismatch &&
                      typeof selectedOrder.clientQuotedTotal === 'number' && (
                        <p className="text-[11px] opacity-90">
                          Total estimado en cliente:{' '}
                          <strong className="tabular-nums">
                            {formatCOP(selectedOrder.clientQuotedTotal)}
                          </strong>{' '}
                          → Total recalculado oficial:{' '}
                          <strong className="tabular-nums">{formatCOP(selectedOrder.total)}</strong>.
                        </p>
                      )}
                    {selectedTrustStatus !== 'verified' && (
                      <p className="text-[11px] opacity-90 leading-relaxed">
                        {isTampered
                          ? 'El contenido guardado del pedido no coincide con la firma HMAC del servidor. Confirma cada producto, tono, precio y valor de domicilio con la clienta antes de procesar.'
                          : isVerificationUnavailable
                          ? 'Este pedido tiene firma HMAC, pero el verificador remoto no respondió o no devolvió un resultado válido. Reintenta más tarde o revisa manualmente precios, cantidades y domicilio antes de confirmar.'
                          : 'Verifica los precios actuales, el domicilio y la disponibilidad con la clienta antes de confirmar este pedido.'}
                      </p>
                    )}
                    {selectedOrder.statusNotes && (
                      <p className="text-[11px] opacity-90 leading-relaxed">
                        {selectedOrder.statusNotes}
                      </p>
                    )}
                    {requiresExplicitOverride && tamperedOverrideTarget?.orderId === selectedOrder.id && (
                      <div
                        className={`mt-2.5 pt-2.5 border-t space-y-2 ${
                          isTampered ? 'border-[#A6203F]/30' : 'border-orange-200'
                        }`}
                      >
                        <p
                          className={`text-[11px] font-semibold ${
                            isTampered ? 'text-[#A6203F]' : 'text-orange-900'
                          }`}
                        >
                          {isTampered
                            ? 'Confirmación bloqueada automáticamente por firma de integridad inválida.'
                            : 'Confirmación bloqueada automáticamente porque la verificación remota de integridad está temporalmente inaccesible.'}{' '}
                          Si ya verificaste precios, cantidades y domicilio con la clienta, puedes autorizar el cambio a{' '}
                          <span className="uppercase">{tamperedOverrideTarget.targetStatus}</span>:
                        </p>
                        <input
                          type="text"
                          value={tamperedOverrideReason}
                          onChange={(e) => setTamperedOverrideReason(e.target.value)}
                          placeholder="Nota de revisión manual (opcional, ej. validado por WhatsApp)"
                          className={`w-full px-3 py-1.5 rounded-xl border bg-[#FFFDFB] text-[11px] text-[#592B40] focus:outline-none ${
                            isTampered
                              ? 'border-[#A6203F]/40 focus:border-[#A6203F]'
                              : 'border-orange-300 focus:border-orange-500'
                          }`}
                        />
                        <div className="flex flex-wrap items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setTamperedOverrideTarget(null);
                              setTamperedOverrideReason('');
                            }}
                            disabled={isSubmittingTamperedOverride}
                            className={`px-3 py-1.5 rounded-xl border bg-[#FFFDFB] text-[11px] font-medium cursor-pointer disabled:opacity-50 ${
                              isTampered
                                ? 'border-[#A6203F]/30 text-[#A6203F] hover:bg-[#FDF0F3]'
                                : 'border-orange-200 text-orange-900 hover:bg-orange-100/60'
                            }`}
                          >
                            Cancelar
                          </button>
                          <button
                            type="button"
                            disabled={isSubmittingTamperedOverride}
                            onClick={async () => {
                              if (!tamperedOverrideTarget) return;
                              setIsSubmittingTamperedOverride(true);
                              try {
                                await handleStatusChange(
                                  tamperedOverrideTarget.orderId,
                                  tamperedOverrideTarget.targetStatus,
                                  {
                                    allowManualIntegrityOverride: true,
                                    manualReviewReason: tamperedOverrideReason.trim(),
                                  }
                                );
                              } finally {
                                setIsSubmittingTamperedOverride(false);
                              }
                            }}
                            className={`px-3 py-1.5 rounded-xl text-white text-[11px] font-semibold cursor-pointer disabled:opacity-50 ${
                              isTampered
                                ? 'bg-[#8C1A35] hover:bg-[#7A162D]'
                                : 'bg-orange-700 hover:bg-orange-800'
                            }`}
                          >
                            {isSubmittingTamperedOverride
                              ? 'Confirmando...'
                              : 'Confirmar tras revisión manual'}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Customer info */}
              <div className="space-y-2">
                <h4 className="font-semibold text-[#592B40] text-[11px] uppercase tracking-wider">
                  Información de Entrega:
                </h4>
                <div className="p-3.5 bg-[#FBF5F7] border border-[#DEC0CA]/50 rounded-xl space-y-1.5">
                  <div className="flex justify-between">
                    <span className="text-[#7A4E63]">Destinatario:</span>
                    <strong>{selectedOrder.customer.fullName}</strong>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-[#7A4E63]">Teléfono:</span>
                    <a
                      href={createWhatsAppUrl(
                        selectedOrder.customer.phone,
                        `¡Hola ${selectedOrder.customer.fullName}! Te escribimos de Dulzara respecto a tu pedido #${selectedOrder.id}.`
                      )}
                      target="_blank"
                      rel="noreferrer"
                      className="text-[#215B44] font-semibold flex items-center gap-1 hover:underline"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      <span>{selectedOrder.customer.phone} (Abrir WhatsApp)</span>
                    </a>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#7A4E63]">Ubicación:</span>
                    <span>{selectedOrder.customer.city}, {selectedOrder.customer.department}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#7A4E63]">Dirección:</span>
                    <span>{selectedOrder.customer.address} (Barrio {selectedOrder.customer.neighborhood})</span>
                  </div>
                  {selectedOrder.customer.notes && (
                    <div className="pt-1.5 border-t border-[#DEC0CA]/35 text-[#592B40]/85 italic">
                      Observaciones: {selectedOrder.customer.notes}
                    </div>
                  )}
                </div>
              </div>

              {/* Fulfillment Breakdown Summary (Snapshotted at Order Time) */}
              {(() => {
                const summary = getOrderSourceSummary(selectedOrder);
                let estimatedSupplierCost = 0;
                let hasAnyRecordedCost = false;
                for (const it of selectedOrder.items) {
                  if (resolveOrderItemSource(it) === 'la_cosmetics') {
                    const invCost = inventoryMap[it.productId]?.supplierCost;
                    if (typeof invCost === 'number' && invCost > 0) {
                      estimatedSupplierCost += invCost * it.quantity;
                      hasAnyRecordedCost = true;
                    }
                  }
                }
                return (
                  <div className="p-3.5 rounded-2xl bg-[#FBF5F7] border border-[#DEC0CA]/70 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#592B40] text-[11px] uppercase tracking-wider inline-flex items-center gap-1.5">
                        <ClipboardList className="w-3.5 h-3.5 text-[#A84B68]" />
                        <span>Resumen de Abastecimiento</span>
                      </span>
                      <span className="text-[10px] text-[#7A4E63]">
                        Origen al momento de compra
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <div className="p-2.5 rounded-xl bg-[#FBF5F7] border border-[#DEC0CA]/60 flex items-center justify-between">
                        <span className="inline-flex items-center gap-1.5 font-medium text-[#592B40]">
                          <Package className="w-3.5 h-3.5 text-[#A84B68]" />
                          <span>Nuestro stock</span>
                        </span>
                        <strong className="tabular-nums text-[#592B40]">
                          {summary.ownUnits} {summary.ownUnits === 1 ? 'unid.' : 'unid.'}
                        </strong>
                      </div>

                      <div className="p-2.5 rounded-xl bg-[#FAF7FD] border border-[#D8C6E8] flex items-center justify-between">
                        <span className="inline-flex items-center gap-1.5 font-semibold text-[#5B3E6D]">
                          <Building2 className="w-3.5 h-3.5 text-[#6D4C82]" />
                          <span>Pedir a L.A. Cosmetics</span>
                        </span>
                        <strong className="tabular-nums text-[#5B3E6D]">
                          {summary.supplierUnits} {summary.supplierUnits === 1 ? 'unid.' : 'unid.'}
                        </strong>
                      </div>
                    </div>

                    {summary.hasSupplier && hasAnyRecordedCost && (
                      <div className="pt-1.5 border-t border-[#DEC0CA]/35 flex items-center justify-between text-[11px] text-[#5B3E6D]">
                        <span>Costo estimado de compra al proveedor:</span>
                        <strong className="tabular-nums">{formatCOP(estimatedSupplierCost)}</strong>
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Items */}
              <div className="space-y-2">
                <h4 className="font-semibold text-[#592B40] text-[11px] uppercase tracking-wider">
                  Productos Solicitados:
                </h4>
                <div className="divide-y divide-[#DEC0CA]/35 border border-[#DEC0CA]/40 rounded-xl overflow-hidden bg-[#FFFDFB]">
                  {selectedOrder.items.map((it) => {
                    const itemSource = resolveOrderItemSource(it);
                    const isItemSupplier = itemSource === 'la_cosmetics';
                    const recordedUnitCost = isItemSupplier
                      ? inventoryMap[it.productId]?.supplierCost
                      : undefined;
                    return (
                      <div
                        key={getCartItemKey(it.productId, it.selectedShade?.id)}
                        className="p-3 flex items-center justify-between gap-2"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-10 h-10 rounded-lg overflow-hidden bg-[#F7ECEF]/40 shrink-0">
                            <BeautyImage
                              src={it.imageUrl}
                              alt={it.name}
                              className="w-full h-full object-cover"
                            />
                          </div>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-medium text-[#592B40]">{it.name}</span>
                              {isItemSupplier ? (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-[#F3EEF8] text-[#5B3E6D] border border-[#D8C6E8] shrink-0">
                                  <Building2 className="w-2.5 h-2.5 text-[#6D4C82]" />
                                  <span>Obtener de L.A. Cosmetics</span>
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-medium bg-[#F7ECEF]/70 text-[#592B40] border border-[#DEC0CA]/70 shrink-0">
                                  <Package className="w-2.5 h-2.5 text-[#A84B68]" />
                                  <span>Nuestro stock</span>
                                </span>
                              )}
                            </div>
                            {it.selectedShade && (
                              <span className="inline-flex items-center gap-1.5 text-[11px] text-[#592B40]/85 bg-[#F7ECEF]/70 px-2 py-0.5 rounded-full my-0.5 border border-[#DEC0CA]/50">
                                <SwatchCircle
                                  colorHex={it.selectedShade.colorHex}
                                  finish={it.selectedShade.finish}
                                  name={it.selectedShade.name}
                                  size="xs"
                                />
                                <span className="font-medium">
                                  {getVariantLabel(it.variantType)}: {it.selectedShade.name}
                                </span>
                              </span>
                            )}
                            <span className="text-[#7A4E63] text-[11px] block">
                              {it.quantity} unid. × {formatCOP(it.price)}
                              {typeof recordedUnitCost === 'number' && recordedUnitCost > 0 && (
                                <span className="text-[#5B3E6D] ml-1.5">
                                  · Costo prov.: {formatCOP(recordedUnitCost)} c/u
                                </span>
                              )}
                            </span>
                          </div>
                        </div>
                        <span className="font-bold tabular-nums text-[#592B40] shrink-0">
                          {formatCOP(it.price * it.quantity)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Totals */}
              <div className="p-3 bg-[#FBF5F7] rounded-xl border border-[#DEC0CA]/50 space-y-1">
                <div className="flex justify-between text-[#7A4E63]">
                  <span>Subtotal:</span>
                  <span className="tabular-nums">{formatCOP(selectedOrder.subtotal)}</span>
                </div>
                {selectedOrder.couponCode && (
                  <div className="flex justify-between text-[#215B44]">
                    <span>Código Club Dulzara / Promo:</span>
                    <span className="font-mono font-semibold">{selectedOrder.couponCode}</span>
                  </div>
                )}
                {typeof selectedOrder.discount === 'number' && selectedOrder.discount > 0 && (
                  <div className="flex justify-between text-[#215B44]">
                    <span>Descuento:</span>
                    <span className="tabular-nums font-semibold">-{formatCOP(selectedOrder.discount)}</span>
                  </div>
                )}
                <div className="flex justify-between text-[#7A4E63]">
                  <span>Envío:</span>
                  <span className="tabular-nums">
                    {selectedOrder.shippingCost === 0 ? 'GRATIS' : formatCOP(selectedOrder.shippingCost)}
                  </span>
                </div>
                <div className="pt-1.5 border-t border-[#DEC0CA]/40 flex justify-between font-bold text-sm text-[#592B40]">
                  <span>Total Pedido:</span>
                  <span className="text-[#A84B68] tabular-nums">{formatCOP(selectedOrder.total)}</span>
                </div>
              </div>

              {/* Attribution / Source */}
              {selectedOrder.attribution &&
                Object.values(selectedOrder.attribution).some((v) => Boolean(v)) && (
                  <div className="p-3 bg-[#FFFDFB] rounded-xl border border-[#DEC0CA]/50 space-y-1.5 text-[11px] text-[#7A4E63]">
                    <span className="font-semibold text-[#592B40] uppercase tracking-wider text-[10px] block">
                      Origen / Atribución
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {selectedOrder.attribution.landingSlug && (
                        <span className="px-2 py-0.5 rounded-full bg-[#F7ECEF] text-[#592B40] font-mono">
                          /promo/{selectedOrder.attribution.landingSlug}
                        </span>
                      )}
                      {selectedOrder.attribution.utmSource && (
                        <span className="px-2 py-0.5 rounded-full bg-[#F7ECEF] text-[#592B40]">
                          Fuente: {selectedOrder.attribution.utmSource}
                        </span>
                      )}
                      {selectedOrder.attribution.utmMedium && (
                        <span className="px-2 py-0.5 rounded-full bg-[#F7ECEF] text-[#592B40]">
                          Medio: {selectedOrder.attribution.utmMedium}
                        </span>
                      )}
                      {selectedOrder.attribution.utmCampaign && (
                        <span className="px-2 py-0.5 rounded-full bg-[#F7ECEF] text-[#592B40]">
                          Campaña: {selectedOrder.attribution.utmCampaign}
                        </span>
                      )}
                    </div>
                  </div>
                )}

            </div>

            <div className="p-4 border-t border-[#DEC0CA]/35 bg-[#FBF5F7] flex justify-between items-center">
              <button
                type="button"
                onClick={() => handleDeleteOrderClick(selectedOrder.id, selectedOrder.customer.fullName, selectedOrder.total)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-[#A6203F] hover:text-[#8C1A35] hover:bg-[#FDF0F3] rounded-xl text-xs font-medium border border-[#A6203F]/30 transition-colors"
                title="Eliminar este pedido permanentemente"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Eliminar Pedido
              </button>
              <button
                type="button"
                onClick={() => setSelectedOrder(null)}
                className="px-5 py-2 btn-dulzara-dark text-xs font-medium rounded-full"
              >
                Cerrar
              </button>
            </div>

          </div>
        </div>
      )}

      {/* Create / Edit Product Modal */}
      {isProductModalOpen && (
        <div className="fixed inset-0 z-50 overflow-hidden bg-[#592B40]/45 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div className="fixed inset-0" onClick={() => !isSavingProduct && setIsProductModalOpen(false)} />
          <div className="relative w-full max-w-2xl bg-[#FFFDFB] rounded-3xl shadow-2xl overflow-hidden border border-[#DEC0CA]/55 z-10 max-h-[90dvh] flex flex-col">
            
            <div className="p-4 sm:p-5 border-b border-[#DEC0CA]/35 bg-[#FBF5F7] flex items-center justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <span className="text-[11px] uppercase tracking-wider text-[#A84B68] font-semibold">
                  Gestión de Inventario
                </span>
                <h3 className="text-lg font-serif-brand font-semibold text-[#592B40] truncate">
                  {editingProduct ? 'Editar Producto' : 'Crear Nuevo Producto'}
                </h3>
              </div>
              <button
                type="button"
                disabled={isSavingProduct}
                onClick={() => setIsProductModalOpen(false)}
                aria-label="Cerrar modal de producto"
                className="p-1.5 text-[#7A4E63] hover:text-[#592B40] hover:bg-[#F7ECEF] rounded-full disabled:opacity-40 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveProduct} className="flex-1 min-h-0 flex flex-col overflow-hidden text-xs">
              <div className="flex-1 min-h-0 overflow-y-auto p-5 sm:p-6 space-y-4">
              
              <div>
                <label className="block font-semibold text-[#592B40] mb-1">
                  Nombre del Producto *
                </label>
                <input
                  type="text"
                  required
                  value={productFormData.name}
                  onChange={(e) => setProductFormData({ ...productFormData, name: e.target.value })}
                  placeholder="Ej: Suero Hidratante Rosa Mosqueta"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#DEC0CA]/55 focus:border-[#A84B68] focus:outline-none"
                />
              </div>

              {/* PROCEDENCIA DEL PRODUCTO (Selector deslizante administrativo) */}
              <div className="p-4 rounded-2xl bg-[#FBF5F7] border border-[#DEC0CA]/55 space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <label className="font-serif-brand font-semibold text-sm text-[#592B40] block">
                      Procedencia del producto
                    </label>
                    <span className="text-[11px] text-[#7A4E63] block">
                      Define si este artículo se controla en nuestro inventario físico o mediante abastecimiento con proveedor.
                    </span>
                  </div>
                  <span className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-[#A84B68] bg-[#F7ECEF]/75 px-2 py-0.5 rounded-md border border-[#DEC0CA]/70">
                    <Lock className="w-2.5 h-2.5" />
                    <span>Solo admin</span>
                  </span>
                </div>

                {/* Aesthetic Sliding Segmented Control */}
                <div
                  role="radiogroup"
                  aria-label="Procedencia del producto"
                  className="relative grid grid-cols-2 p-1 rounded-2xl bg-[#F7ECEF]/75 border border-[#DEC0CA]/80 select-none"
                >
                  {/* Sliding Active Thumb */}
                  <div
                    aria-hidden="true"
                    className="absolute top-1 bottom-1 left-1 w-[calc(50%-4px)] rounded-xl bg-[#FFFDFB] shadow-sm border border-[#DEC0CA]/80 transition-transform duration-200 ease-out pointer-events-none"
                    style={{
                      transform:
                        productFormData.source === 'la_cosmetics'
                          ? 'translateX(100%)'
                          : 'translateX(0%)',
                    }}
                  />

                  <button
                    type="button"
                    role="radio"
                    aria-checked={productFormData.source === 'nuestro_stock'}
                    onClick={() =>
                      setProductFormData((prev) => ({
                        ...prev,
                        source: 'nuestro_stock',
                      }))
                    }
                    className={`relative z-10 py-2.5 px-3 rounded-xl flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                      productFormData.source === 'nuestro_stock'
                        ? 'text-[#592B40]'
                        : 'text-[#7A4E63] hover:text-[#592B40]'
                    }`}
                  >
                    <Package
                      className={`w-4 h-4 shrink-0 ${
                        productFormData.source === 'nuestro_stock'
                          ? 'text-[#A84B68]'
                          : 'text-[#7A4E63]/65'
                      }`}
                    />
                    <div className="text-left leading-tight">
                      <span className="block text-xs font-semibold">Nuestro stock</span>
                      <span className="hidden sm:block text-[10px] text-[#7A4E63]">
                        Existencias físicas propias
                      </span>
                    </div>
                  </button>

                  <button
                    type="button"
                    role="radio"
                    aria-checked={productFormData.source === 'la_cosmetics'}
                    onClick={() =>
                      setProductFormData((prev) => ({
                        ...prev,
                        source: 'la_cosmetics',
                      }))
                    }
                    className={`relative z-10 py-2.5 px-3 rounded-xl flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                      productFormData.source === 'la_cosmetics'
                        ? 'text-[#5B3E6D]'
                        : 'text-[#7A4E63] hover:text-[#592B40]'
                    }`}
                  >
                    <Building2
                      className={`w-4 h-4 shrink-0 ${
                        productFormData.source === 'la_cosmetics'
                          ? 'text-[#6D4C82]'
                          : 'text-[#7A4E63]/65'
                      }`}
                    />
                    <div className="text-left leading-tight">
                      <span className="block text-xs font-semibold">L.A. Cosmetics</span>
                      <span className="hidden sm:block text-[10px] text-[#7A4E63]">
                        Proveedor bajo abastecimiento
                      </span>
                    </div>
                  </button>
                </div>

                {/* Adaptive Stock vs. Supplier Fulfillment Panel */}
                {(() => {
                  const activeCatObj =
                    categoryOptions.find((c) => c.id === productFormData.categoryId) ||
                    categoryOptions.find(
                      (c) => c.name.toLowerCase() === (productFormData.category || '').toLowerCase()
                    );
                  const availableSubs = activeCatObj?.subcategories || [];

                  const handleCategorySelectChange = (selectedName: string) => {
                    const nextCat = categoryOptions.find((c) => c.name === selectedName);
                    setProductFormData((prev) => ({
                      ...prev,
                      category: selectedName,
                      categoryId: nextCat && !nextCat.id.startsWith('fallback-') ? nextCat.id : '',
                      subcategory: '',
                      subcategoryId: '',
                    }));
                  };

                  const handleSubcategorySelectChange = (selectedSubId: string) => {
                    if (!selectedSubId) {
                      setProductFormData((prev) => ({
                        ...prev,
                        subcategory: '',
                        subcategoryId: '',
                      }));
                      return;
                    }
                    const foundSub = availableSubs.find((s) => s.id === selectedSubId);
                    setProductFormData((prev) => ({
                      ...prev,
                      subcategory: foundSub ? foundSub.name : '',
                      subcategoryId: foundSub ? foundSub.id : '',
                    }));
                  };

                  const categorySelectors = (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block font-semibold text-[#592B40] mb-1">
                          Categoría *
                        </label>
                        <select
                          value={productFormData.category}
                          onChange={(e) => handleCategorySelectChange(e.target.value)}
                          className="w-full px-3.5 py-2.5 rounded-xl border border-[#DEC0CA]/55 bg-[#FFFDFB] focus:outline-none"
                        >
                          {categoryNamesList.map((cat) => (
                            <option key={cat} value={cat}>
                              {cat}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block font-semibold text-[#592B40] mb-1">
                          Subcategoría <span className="font-normal text-[#7A4E63]">(opcional)</span>
                        </label>
                        {availableSubs.length > 0 ? (
                          <select
                            value={
                              productFormData.subcategoryId ||
                              availableSubs.find(
                                (s) =>
                                  s.name.toLowerCase() ===
                                  (productFormData.subcategory || '').toLowerCase()
                              )?.id ||
                              ''
                            }
                            onChange={(e) => handleSubcategorySelectChange(e.target.value)}
                            className="w-full px-3.5 py-2.5 rounded-xl border border-[#DEC0CA]/55 bg-[#FFFDFB] focus:outline-none"
                          >
                            <option value="">Sin subcategoría</option>
                            {availableSubs.map((sub) => (
                              <option key={sub.id} value={sub.id}>
                                {sub.name}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <div className="px-3.5 py-2.5 rounded-xl border border-dashed border-[#DEC0CA]/80 bg-[#FBF5F7] text-[11px] text-[#7A4E63]">
                            Crea subcategorías en el apartado «Categorías»
                          </div>
                        )}
                      </div>
                    </div>
                  );

                  return productFormData.source === 'nuestro_stock' ? (
                    <div className="space-y-3.5 pt-1">
                      {categorySelectors}

                      <div>
                        <label className="block font-semibold text-[#592B40] mb-1">
                          Existencias en Bodega (Stock físico) *
                        </label>
                        <input
                          type="number"
                          required
                          min={0}
                          disabled={hasVariants && productFormData.shades.length > 0}
                          value={
                            hasVariants && productFormData.shades.length > 0
                              ? computeProductStock(productFormData.shades, productFormData.stock)
                              : productFormData.stock
                          }
                          onChange={(e) =>
                            setProductFormData({ ...productFormData, stock: Number(e.target.value) })
                          }
                          className={`w-full px-3.5 py-2.5 rounded-xl border border-[#DEC0CA]/55 bg-[#FFFDFB] focus:border-[#A84B68] focus:outline-none tabular-nums ${
                            hasVariants && productFormData.shades.length > 0
                              ? 'bg-[#F7ECEF]/50 text-[#7A4E63] cursor-not-allowed font-bold'
                              : ''
                          }`}
                        />
                        {hasVariants && productFormData.shades.length > 0 && (
                          <span className="text-[10px] text-[#A84B68] font-medium block mt-0.5">
                            ✦ Calculado automáticamente como la suma del stock físico de sus {productFormData.shades.length} variantes.
                          </span>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-3.5 pt-1 animate-in fade-in duration-150">
                      {categorySelectors}

                      <div className="grid grid-cols-1 gap-4">

                      <div>
                        <label className="block font-semibold text-[#5B3E6D] mb-1">
                          Costo de adquisición al proveedor (COP · Interno)
                        </label>
                        <input
                          type="text"
                          inputMode="numeric"
                          value={productFormData.supplierCost}
                          onChange={(e) =>
                            setProductFormData({
                              ...productFormData,
                              supplierCost: e.target.value.replace(/[^\d.]/g, ''),
                            })
                          }
                          onBlur={() =>
                            setProductFormData((prev) => ({
                              ...prev,
                              supplierCost: formatCOPInputString(prev.supplierCost),
                            }))
                          }
                          placeholder="Ej: 22.000 (opcional)"
                          className="w-full px-3.5 py-2.5 rounded-xl border border-[#D8C6E8] bg-[#FFFDFB] focus:border-[#6D4C82] focus:outline-none tabular-nums"
                        />
                        {(() => {
                          const sale = parseCOPInteger(productFormData.price);
                          const cost = parseCOPInteger(productFormData.supplierCost);
                          if (sale > 0 && cost > 0) {
                            const margin = sale - cost;
                            const pct = Math.round((margin / sale) * 100);
                            return (
                              <span
                                className={`text-[10.5px] font-medium block mt-0.5 tabular-nums ${
                                  margin >= 0 ? 'text-[#215B44]' : 'text-[#A6203F]'
                                }`}
                              >
                                Margen estimado: {margin >= 0 ? '+' : '-'}
                                {formatCOP(Math.abs(margin))} ({pct}%) · Privado
                              </span>
                            );
                          }
                          return (
                            <span className="text-[10px] text-[#7A4E63] block mt-0.5">
                              Registro interno para control de compras. Nunca se muestra a clientes.
                            </span>
                          );
                        })()}
                      </div>
                    </div>

                    {/* Supplier Fulfillment Availability 3-State Control */}
                    <div className="space-y-1.5">
                      <label className="block font-semibold text-[#592B40]">
                        Disponibilidad para abastecimiento (L.A. Cosmetics) *
                      </label>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        {(
                          [
                            {
                              value: 'disponible',
                              label: 'Disponible',
                              desc: 'Visible para compra',
                              activeClass:
                                'bg-[#E8F3EC] border-[#215B44]/50 text-[#215B44] ring-1 ring-[#215B44]/25',
                            },
                            {
                              value: 'agotado_temporal',
                              label: 'Temp. agotado',
                              desc: 'Oculto en tienda',
                              activeClass:
                                'bg-[#FDF0F3] border-[#A6203F]/40 text-[#A6203F] ring-1 ring-[#A6203F]/25',
                            },
                            {
                              value: 'pendiente_confirmacion',
                              label: 'Pend. confirmación',
                              desc: 'Oculto hasta confirmar',
                              activeClass:
                                'bg-amber-50 border-amber-300 text-amber-900 ring-1 ring-amber-200',
                            },
                          ] as {
                            value: SupplierAvailabilityStatus;
                            label: string;
                            desc: string;
                            activeClass: string;
                          }[]
                        ).map((opt) => {
                          const isSelectedOpt =
                            productFormData.supplierStatus === opt.value;
                          return (
                            <button
                              key={opt.value}
                              type="button"
                              onClick={() =>
                                setProductFormData((prev) => ({
                                  ...prev,
                                  supplierStatus: opt.value,
                                }))
                              }
                              className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                                isSelectedOpt
                                  ? opt.activeClass
                                  : 'bg-[#FFFDFB] border-[#DEC0CA]/70 text-[#7A4E63] hover:border-[#A84B68]'
                              }`}
                            >
                              <span className="block text-xs font-semibold leading-tight">
                                {opt.label}
                              </span>
                              <span className="block text-[10px] opacity-75 mt-0.5">
                                {opt.desc}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                      <p className="text-[10.5px] text-[#5B3E6D]/80">
                        Los productos de L.A. Cosmetics no se contabilizan como existencias físicas propias ni requieren inventar cantidades.
                      </p>
                    </div>
                  </div>
                  );
                })()}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block font-semibold text-[#592B40] mb-1">
                    Precio de Venta ($)
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={productFormData.price}
                    onChange={(e) =>
                      setProductFormData({
                        ...productFormData,
                        price: e.target.value.replace(/[^\d.]/g, ''),
                      })
                    }
                    onBlur={() =>
                      setProductFormData((prev) => ({
                        ...prev,
                        price: formatCOPInputString(prev.price),
                      }))
                    }
                    placeholder="Ej: 45.000"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#DEC0CA]/55 focus:border-[#A84B68] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-[#592B40] mb-1">
                    Precio Original / Antes (Opcional para descuento)
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={productFormData.originalPrice}
                    onChange={(e) =>
                      setProductFormData({
                        ...productFormData,
                        originalPrice: e.target.value.replace(/[^\d.]/g, ''),
                      })
                    }
                    onBlur={() =>
                      setProductFormData((prev) => ({
                        ...prev,
                        originalPrice: formatCOPInputString(prev.originalPrice),
                      }))
                    }
                    placeholder="Ej: 55.000"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#DEC0CA]/55 focus:border-[#A84B68] focus:outline-none"
                  />
                </div>
              </div>

              {/* CLASIFICACIÓN DE MARCA RECONOCIDA (Interruptor desactivado por defecto) */}
              <div className="p-4 rounded-2xl bg-[#FBF5F7] border border-[#DEC0CA]/55 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="space-y-0.5">
                    <span className="font-serif-brand font-semibold text-sm text-[#592B40] block">
                      ¿Es una marca reconocida?
                    </span>
                    <span className="text-[11px] text-[#7A4E63] block">
                      {productFormData.isRecognizedBrand
                        ? 'Este producto aparecerá simultáneamente en el catálogo general y en la página exclusiva de su marca.'
                        : 'Desactivado: el producto funcionará únicamente dentro del catálogo general de Dulzara.'}
                    </span>
                  </div>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={productFormData.isRecognizedBrand}
                    aria-label="¿Es una marca reconocida?"
                    onClick={() =>
                      setProductFormData((prev) => ({
                        ...prev,
                        isRecognizedBrand: !prev.isRecognizedBrand,
                        brandId: !prev.isRecognizedBrand ? prev.brandId : '',
                      }))
                    }
                    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
                      productFormData.isRecognizedBrand
                        ? 'bg-[#A84B68] border-[#A84B68]'
                        : 'bg-[#F7ECEF] border-[#DEC0CA]/55'
                    }`}
                  >
                    <span
                      className={`inline-block h-4.5 w-4.5 transform rounded-full bg-[#FFFDFB] shadow-xs transition-transform ${
                        productFormData.isRecognizedBrand ? 'translate-x-5.5' : 'translate-x-0.5'
                      }`}
                    />
                  </button>
                </div>

                {productFormData.isRecognizedBrand && (
                  <div className="pt-3 border-t border-[#DEC0CA]/35 space-y-2.5 animate-in fade-in duration-150">
                    {brands.length === 0 ? (
                      <div className="p-3 rounded-xl bg-[#FBF5F7] border border-[#DEC0CA]/70 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px] text-[#592B40]/85">
                        <span>
                          Aún no has creado marcas en el panel administrativo. Crea una primero en la pestaña <strong>Marcas</strong>.
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setIsProductModalOpen(false);
                            setActiveTab('marcas');
                            setBrandCreateTrigger((c) => c + 1);
                          }}
                          className="px-3 py-1.5 rounded-lg btn-dulzara-primary font-semibold transition-colors shrink-0 cursor-pointer"
                        >
                          Crear marca ahora
                        </button>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        <label className="block text-[11px] font-semibold text-[#592B40]">
                          Selecciona la marca *
                        </label>
                        <div className="flex items-center gap-3">
                          <select
                            required
                            value={productFormData.brandId}
                            onChange={(e) =>
                              setProductFormData({
                                ...productFormData,
                                brandId: e.target.value,
                              })
                            }
                            className="flex-1 px-3.5 py-2.5 rounded-xl border border-[#DEC0CA]/55 bg-[#FFFDFB] focus:border-[#A84B68] focus:outline-none text-xs font-medium text-[#592B40]"
                          >
                            <option value="">— Elegir una marca registrada —</option>
                            {brands.map((b) => (
                              <option key={b.id} value={b.id}>
                                {b.name}
                              </option>
                            ))}
                          </select>

                          {productFormData.brandId && brandById.get(productFormData.brandId) && (
                            <div className="w-11 h-11 rounded-xl bg-[#FFFDFB] border border-[#DEC0CA]/70 p-1.5 flex items-center justify-center shrink-0">
                              <img
                                src={brandById.get(productFormData.brandId)!.logoUrl}
                                alt={brandById.get(productFormData.brandId)!.name}
                                className="max-w-full max-h-full object-contain"
                              />
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* GESTOR RÁPIDO DE TONOS, ACABADOS Y VARIACIONES (1-CLICK TEMPLATES) */}
              <div className="p-4 rounded-2xl bg-[#FBF5F7] border border-[#DEC0CA]/55 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="flex items-center gap-2.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={hasVariants}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setHasVariants(checked);
                        if (checked && productFormData.shades.length === 0) {
                          handleAddEmptyShadeRow();
                        }
                      }}
                      className="rounded text-[#A84B68] focus:ring-[#A84B68] w-4 h-4"
                    />
                    <span className="font-serif-brand font-semibold text-sm text-[#592B40]">
                      ¿Este producto tiene tonos, aromas o diseños?
                    </span>
                  </label>

                  {hasVariants && (
                    <span className="text-[11px] font-semibold text-[#A84B68] bg-[#F7ECEF] px-2.5 py-0.5 rounded-full border border-[#DEC0CA]/55 tabular-nums">
                      {productFormData.source === 'la_cosmetics'
                        ? `${
                            productFormData.shades.filter((s) => s.available !== false).length
                          } de ${productFormData.shades.length} disponibles`
                        : `Stock físico variantes: ${computeProductStock(productFormData.shades, 0)} unid.`}
                    </span>
                  )}
                </div>

                {hasVariants && (
                  <div className="space-y-4 pt-2 border-t border-[#DEC0CA]/35">
                    {/* Variant Type Selector */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      {(
                        [
                          { value: 'tono', label: '🎨 Tono / Color' },
                          { value: 'aroma', label: '🍓 Aroma / Fruta' },
                          { value: 'estilo', label: '✨ Diseño / Estilo' },
                        ] as { value: VariantType; label: string }[]
                      ).map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() =>
                            setProductFormData((prev) => ({
                              ...prev,
                              variantType: opt.value,
                            }))
                          }
                          className={`py-2 px-3 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
                            productFormData.variantType === opt.value
                              ? 'bg-[#A84B68] text-white border-[#A84B68] shadow-2xs'
                              : 'bg-[#FFFDFB] text-[#592B40] border-[#DEC0CA]/55 hover:bg-[#F7ECEF]/60'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>

                    {/* 3 Botones de Plantilla Rápida de 1 Clic */}
                    <div className="space-y-1.5">
                      <span className="text-[11px] font-semibold text-[#592B40]/85 block">
                        Plantillas Rápidas de 1 Clic (ahorra tiempo agregando tonos frecuentes):
                      </span>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => handleApplyShadeTemplate('rostro')}
                          className="px-3 py-1.5 rounded-xl bg-[#F7ECEF] hover:bg-[#E6C1CC]/45 text-[#592B40] font-semibold text-[11px] border border-[#DEC0CA]/55 transition-all cursor-pointer"
                        >
                          ⚡ Autocompletar Rostro (Polvos/Bases)
                        </button>
                        <button
                          type="button"
                          onClick={() => handleApplyShadeTemplate('labios')}
                          className="px-3 py-1.5 rounded-xl bg-[#F7ECEF] hover:bg-[#E6C1CC]/45 text-[#592B40] font-semibold text-[11px] border border-[#DEC0CA]/55 transition-all cursor-pointer"
                        >
                          ⚡ Autocompletar Labios/Gloss
                        </button>
                        <button
                          type="button"
                          onClick={() => handleApplyShadeTemplate('ojos')}
                          className="px-3 py-1.5 rounded-xl bg-[#F7ECEF] hover:bg-[#E6C1CC]/45 text-[#592B40] font-semibold text-[11px] border border-[#DEC0CA]/55 transition-all cursor-pointer"
                        >
                          ⚡ Autocompletar Ojos/Cejas
                        </button>
                      </div>
                    </div>

                    {/* List of Editable Shades */}
                    <div className="space-y-3">
                      {productFormData.shades.map((shade, idx) => (
                        <div
                          key={shade.id}
                          className="p-3 rounded-2xl bg-[#FFFDFB] border border-[#DEC0CA]/70 shadow-2xs space-y-2.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <SwatchCircle
                                colorHex={shade.colorHex}
                                finish={shade.finish}
                                name={shade.name || `Variante ${idx + 1}`}
                                stock={shade.stock}
                                isAvailable={
                                  productFormData.source === 'la_cosmetics'
                                    ? shade.available !== false
                                    : shade.stock > 0
                                }
                                size="md"
                              />
                              <span className="text-xs font-semibold text-[#592B40]">
                                {getVariantLabel(productFormData.variantType)} #{idx + 1}{' '}
                                {shade.name ? `· ${shade.name}` : ''}
                              </span>
                            </div>

                            <button
                              type="button"
                              onClick={() => handleRemoveShadeRow(shade.id)}
                              className="text-[#A6203F] hover:text-[#A6203F] hover:bg-[#FDF0F3] p-1 rounded-lg transition-colors"
                              title="Eliminar esta variante"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center">
                            {/* Name */}
                            <div className="sm:col-span-4">
                              <label className="block text-[10px] font-semibold text-[#7A4E63] mb-0.5">
                                Nombre *
                              </label>
                              <input
                                type="text"
                                required
                                value={shade.name}
                                onChange={(e) =>
                                  handleUpdateShadeRow(shade.id, { name: e.target.value })
                                }
                                placeholder="Ej: 02 Beige Natural"
                                className="w-full px-2.5 py-1.5 rounded-lg border border-[#DEC0CA]/55 focus:border-[#A84B68] focus:outline-none text-xs"
                              />
                            </div>

                            {/* Color Picker */}
                            <div className="sm:col-span-2">
                              <label className="block text-[10px] font-semibold text-[#7A4E63] mb-0.5">
                                Color Hex
                              </label>
                              <div className="flex items-center gap-1.5">
                                <input
                                  type="color"
                                  value={shade.colorHex || '#E88CA5'}
                                  onChange={(e) =>
                                    handleUpdateShadeRow(shade.id, {
                                      colorHex: e.target.value,
                                    })
                                  }
                                  className="w-7 h-7 rounded-lg border border-[#DEC0CA]/55 cursor-pointer p-0.5 bg-[#FFFDFB] shrink-0"
                                />
                                <input
                                  type="text"
                                  value={shade.colorHex}
                                  onChange={(e) =>
                                    handleUpdateShadeRow(shade.id, {
                                      colorHex: e.target.value,
                                    })
                                  }
                                  className="w-full px-1.5 py-1.5 rounded-lg border border-[#DEC0CA]/55 text-[10px] font-mono uppercase focus:outline-none"
                                />
                              </div>
                            </div>

                            {/* Finish */}
                            <div className="sm:col-span-3">
                              <label className="block text-[10px] font-semibold text-[#7A4E63] mb-0.5">
                                Textura / Acabado
                              </label>
                              <select
                                value={shade.finish || 'matte'}
                                onChange={(e) =>
                                  handleUpdateShadeRow(shade.id, {
                                    finish: e.target.value as ShadeFinish,
                                  })
                                }
                                className="w-full px-2 py-1.5 rounded-lg border border-[#DEC0CA]/55 bg-[#FFFDFB] text-xs focus:outline-none"
                              >
                                <option value="matte">Mate</option>
                                <option value="glossy">Brillante / Gloss</option>
                                <option value="shimmer">Iluminador / Shimmer</option>
                              </select>
                            </div>

                            {/* Stock (Nuestro stock) OR Availability Toggle (L.A. Cosmetics) */}
                            <div className="sm:col-span-3">
                              {productFormData.source === 'la_cosmetics' ? (
                                <>
                                  <label className="block text-[10px] font-semibold text-[#7A4E63] mb-0.5">
                                    Disponibilidad
                                  </label>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleUpdateShadeRow(shade.id, {
                                        available: shade.available === false ? true : false,
                                      })
                                    }
                                    className={`w-full px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                                      shade.available !== false
                                        ? 'bg-[#E8F3EC] border-[#215B44]/40 text-[#215B44] hover:bg-[#E8F3EC]'
                                        : 'bg-[#FDF0F3] border-[#A6203F]/30 text-[#A6203F] hover:bg-[#FDF0F3]'
                                    }`}
                                  >
                                    {shade.available !== false ? 'Disponible' : 'Agotado'}
                                  </button>
                                </>
                              ) : (
                                <>
                                  <label className="block text-[10px] font-semibold text-[#7A4E63] mb-0.5">
                                    Stock del tono
                                  </label>
                                  <input
                                    type="number"
                                    min={0}
                                    value={shade.stock}
                                    onChange={(e) =>
                                      handleUpdateShadeRow(shade.id, {
                                        stock: Math.max(0, Number(e.target.value) || 0),
                                      })
                                    }
                                    className="w-full px-2.5 py-1.5 rounded-lg border border-[#DEC0CA]/55 focus:border-[#A84B68] focus:outline-none text-xs font-semibold tabular-nums"
                                  />
                                </>
                              )}
                            </div>
                          </div>

                          {/* 12-Color Makeup Quick Palette + Hint + Optional Image */}
                          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 pt-1 items-center">
                            <div className="sm:col-span-5">
                              <label className="block text-[10px] font-semibold text-[#7A4E63] mb-0.5">
                                Micro-guía para clienta (Opcional)
                              </label>
                              <input
                                type="text"
                                value={shade.hint || ''}
                                onChange={(e) =>
                                  handleUpdateShadeRow(shade.id, { hint: e.target.value })
                                }
                                placeholder="Ej: Piel clara a media / Olor a fresa"
                                className="w-full px-2.5 py-1.5 rounded-lg border border-[#DEC0CA]/55 focus:border-[#A84B68] focus:outline-none text-xs"
                              />
                            </div>

                            <div className="sm:col-span-7">
                              <label className="block text-[10px] font-semibold text-[#7A4E63] mb-0.5">
                                Foto específica del tono (Opcional)
                              </label>
                              <input
                                id={`shade-file-upload-${shade.id}`}
                                type="file"
                                accept="image/*"
                                onChange={(e) => handleShadeImageUpload(shade.id, e)}
                                className="hidden"
                              />
                              <div className="flex items-center gap-2">
                                {shade.imageUrl ? (
                                  <div className="w-8 h-8 rounded-lg overflow-hidden border border-[#DEC0CA]/55 bg-[#F7ECEF]/40 shrink-0">
                                    <BeautyImage
                                      src={shade.imageUrl}
                                      alt={shade.name || 'Foto del tono'}
                                      category={productFormData.category}
                                      className="w-full h-full object-cover"
                                    />
                                  </div>
                                ) : null}

                                <label
                                  htmlFor={`shade-file-upload-${shade.id}`}
                                  className="flex-1 py-1.5 px-2.5 rounded-lg bg-[#F7ECEF]/70 hover:bg-[#F7ECEF] border border-[#DEC0CA]/55 text-[#592B40] font-semibold text-[11px] flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                                >
                                  {compressingShadeId === shade.id ? (
                                    <>
                                      <Loader2 className="w-3.5 h-3.5 animate-spin text-[#A84B68]" />
                                      <span>Procesando foto...</span>
                                    </>
                                  ) : (
                                    <>
                                      <Upload className="w-3.5 h-3.5 text-[#A84B68] shrink-0" />
                                      <span className="truncate">
                                        {shade.imageUrl
                                          ? 'Cambiar foto del tono'
                                          : 'Adjuntar foto del dispositivo'}
                                      </span>
                                    </>
                                  )}
                                </label>

                                {shade.imageUrl && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleUpdateShadeRow(shade.id, { imageUrl: '' })
                                    }
                                    className="px-2 py-1.5 rounded-lg text-[10px] font-medium text-[#A6203F] hover:bg-[#FDF0F3] border border-[#A6203F]/30 transition-colors shrink-0 cursor-pointer"
                                    title="Quitar foto específica y usar la foto general del producto"
                                  >
                                    Quitar
                                  </button>
                                )}
                              </div>
                            </div>
                          </div>

                          {/* Quick 12-Color Makeup Palette */}
                          <div className="flex items-center flex-wrap gap-1.5 pt-1">
                            <span className="text-[10px] text-[#7A4E63] mr-1">
                              Paleta rápida:
                            </span>
                            {MAKEUP_QUICK_PALETTE.map((swatch) => (
                              <button
                                key={swatch.hex}
                                type="button"
                                onClick={() =>
                                  handleUpdateShadeRow(shade.id, {
                                    colorHex: swatch.hex,
                                  })
                                }
                                title={`${swatch.name} (${swatch.hex})`}
                                className={`w-4 h-4 rounded-full border transition-transform hover:scale-125 cursor-pointer ${
                                  shade.colorHex.toUpperCase() === swatch.hex.toUpperCase()
                                    ? 'ring-2 ring-[#A84B68] ring-offset-1 border-white scale-110'
                                    : 'border-[#592B40]/20'
                                }`}
                                style={{ backgroundColor: swatch.hex }}
                              />
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>

                    <button
                      type="button"
                      onClick={handleAddEmptyShadeRow}
                      className="w-full py-2 px-3 rounded-xl border border-dashed border-[#A84B68] text-[#A84B68] hover:bg-[#F7ECEF]/50 font-semibold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                      <span>Añadir otro {getVariantLabel(productFormData.variantType).toLowerCase()} manualmente</span>
                    </button>
                  </div>
                )}
              </div>

              <div>
                <label className="block font-semibold text-[#592B40] mb-1">
                  Descripción Corta (Vista en catálogo) *
                </label>
                <input
                  type="text"
                  required
                  value={productFormData.shortDescription}
                  onChange={(e) =>
                    setProductFormData({ ...productFormData, shortDescription: e.target.value })
                  }
                  placeholder="Una línea concisa sobre el beneficio principal"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#DEC0CA]/55 focus:border-[#A84B68] focus:outline-none"
                />
              </div>

              <div>
                <label className="block font-semibold text-[#592B40] mb-1">
                  Descripción Completa
                </label>
                <textarea
                  rows={3}
                  value={productFormData.description}
                  onChange={(e) =>
                    setProductFormData({ ...productFormData, description: e.target.value })
                  }
                  placeholder="Detalles sobre la fórmula, textura y beneficios para la piel..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#DEC0CA]/55 focus:border-[#A84B68] focus:outline-none resize-none"
                />
              </div>

              <div>
                <label className="block font-semibold text-[#592B40] mb-1.5">
                  Fotografía Principal del Producto *
                </label>
                <input
                  id="product-main-file-upload"
                  type="file"
                  accept="image/*"
                  onChange={handleProductImageUpload}
                  className="hidden"
                />

                <div className="p-3.5 rounded-2xl bg-[#FBF5F7] border border-[#DEC0CA]/55 flex flex-col sm:flex-row items-center gap-3.5">
                  {/* Visual Preview */}
                  <div className="w-20 h-20 rounded-xl overflow-hidden border border-[#DEC0CA]/70 bg-[#F7ECEF]/40 flex items-center justify-center shrink-0">
                    {productFormData.imageUrl ? (
                      <BeautyImage
                        src={productFormData.imageUrl}
                        alt="Previsualización del producto"
                        category={productFormData.category}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="text-center p-2 text-[#A84B68]/70">
                        <ImageIcon className="w-6 h-6 mx-auto" />
                      </div>
                    )}
                  </div>

                  <div className="flex-1 w-full space-y-1.5 text-center sm:text-left">
                    <label
                      htmlFor="product-main-file-upload"
                      className="w-full sm:w-auto inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-[#F7ECEF] hover:bg-[#E6C1CC]/40 border border-[#DEC0CA]/55 text-[#592B40] font-semibold text-xs cursor-pointer transition-colors shadow-2xs"
                    >
                      {isCompressingProductImage ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin text-[#A84B68]" />
                          <span>Optimizando foto...</span>
                        </>
                      ) : (
                        <>
                          <Upload className="w-4 h-4 text-[#A84B68]" />
                          <span>
                            {productFormData.imageUrl
                              ? 'Cambiar foto desde tu dispositivo'
                              : 'Seleccionar foto desde tu dispositivo'}
                          </span>
                        </>
                      )}
                    </label>
                    <p className="text-[11px] text-[#7A4E63] leading-snug">
                      Elige una foto de tu celular o computador. Se optimiza automáticamente y queda guardada con el producto en la base de datos.
                    </p>
                  </div>
                </div>
              </div>

              {/* Galería adicional de fotos (hasta 4 fotos extra) */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="block font-semibold text-[#592B40]">
                    Galería adicional de fotos{' '}
                    <span className="font-normal text-[#7A4E63]">
                      ({productFormData.galleryImages.length}/4 opcional)
                    </span>
                  </label>
                  {productFormData.galleryImages.length < 4 && (
                    <label
                      htmlFor="product-gallery-file-upload"
                      className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-[#FBF5F7] hover:bg-[#F7ECEF] border border-[#DEC0CA]/55 text-[#592B40] text-[11px] font-semibold cursor-pointer transition-colors"
                    >
                      {isCompressingGalleryImage ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-[#A84B68]" />
                          <span>Optimizando...</span>
                        </>
                      ) : (
                        <>
                          <Plus className="w-3.5 h-3.5 text-[#A84B68]" />
                          <span>Agregar fotos</span>
                        </>
                      )}
                    </label>
                  )}
                  <input
                    id="product-gallery-file-upload"
                    type="file"
                    accept="image/*"
                    multiple
                    onChange={handleGalleryImageUpload}
                    className="hidden"
                  />
                </div>

                {productFormData.galleryImages.length > 0 ? (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 p-3 rounded-2xl bg-[#FBF5F7] border border-[#DEC0CA]/70">
                    {productFormData.galleryImages.map((imgUrl, idx) => (
                      <div
                        key={`gallery-${idx}`}
                        className="relative group rounded-xl overflow-hidden border border-[#DEC0CA]/70 bg-[#FFFDFB] aspect-square"
                      >
                        <img
                          src={imgUrl}
                          alt={`Foto adicional ${idx + 1}`}
                          className="w-full h-full object-cover"
                        />
                        <div className="absolute inset-x-1 bottom-1 flex items-center justify-between gap-1 bg-[#592B40]/75 backdrop-blur-xs rounded-lg px-1 py-0.5">
                          <div className="flex items-center gap-0.5">
                            <button
                              type="button"
                              onClick={() => handleMoveGalleryImage(idx, -1)}
                              disabled={idx === 0}
                              aria-label="Mover foto a la izquierda"
                              className="p-0.5 text-white/90 hover:text-white disabled:opacity-35 cursor-pointer"
                            >
                              <ChevronLeft className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleMoveGalleryImage(idx, 1)}
                              disabled={idx === productFormData.galleryImages.length - 1}
                              aria-label="Mover foto a la derecha"
                              className="p-0.5 text-white/90 hover:text-white disabled:opacity-35 cursor-pointer"
                            >
                              <ChevronRight className="w-3 h-3" />
                            </button>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleRemoveGalleryImage(idx)}
                            aria-label="Eliminar foto adicional"
                            className="p-0.5 text-[#E6C1CC] hover:text-white cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-[11px] text-[#7A4E63]">
                    Agrega fotos de textura, swatches o empaque para enriquecer la vista rápida del producto.
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block font-semibold text-[#592B40] mb-1">
                    Beneficios (uno por línea)
                  </label>
                  <textarea
                    rows={2}
                    value={productFormData.benefits}
                    onChange={(e) =>
                      setProductFormData({ ...productFormData, benefits: e.target.value })
                    }
                    placeholder="Hidrata por 24 horas&#10;Acabado satinado"
                    className="w-full px-3.5 py-2 rounded-xl border border-[#DEC0CA]/55 focus:outline-none resize-none"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-[#592B40] mb-1">
                    Ingredientes Clave
                  </label>
                  <textarea
                    rows={2}
                    value={productFormData.ingredients}
                    onChange={(e) =>
                      setProductFormData({ ...productFormData, ingredients: e.target.value })
                    }
                    placeholder="Niacinamida, Ácido Hialurónico, Rosa Mosqueta"
                    className="w-full px-3.5 py-2 rounded-xl border border-[#DEC0CA]/55 focus:outline-none resize-none"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-[#592B40] mb-1">
                  Modo de Uso (Opcional)
                </label>
                <textarea
                  rows={2}
                  value={productFormData.howToUse}
                  onChange={(e) =>
                    setProductFormData({ ...productFormData, howToUse: e.target.value })
                  }
                  placeholder="Aplica suavemente sobre la piel limpia con movimientos ascendentes..."
                  className="w-full px-3.5 py-2 rounded-xl border border-[#DEC0CA]/55 focus:outline-none resize-none"
                />
              </div>

              <div className="flex items-center gap-2 pt-2">
                <input
                  type="checkbox"
                  id="featured-check"
                  checked={productFormData.isFeatured}
                  onChange={(e) =>
                    setProductFormData({ ...productFormData, isFeatured: e.target.checked })
                  }
                  className="rounded text-[#A84B68] focus:ring-[#A84B68]"
                />
                <label htmlFor="featured-check" className="font-semibold text-[#592B40]">
                  Destacar este producto en la página principal
                </label>
              </div>

              {productFormError && (
                <div className="p-3 rounded-xl bg-[#FDF0F3] border border-[#A6203F]/30 text-[#A6203F] text-xs font-medium">
                  {productFormError}
                </div>
              )}
              </div>

              <div className="px-5 sm:px-6 py-3.5 border-t border-[#DEC0CA]/35 bg-[#FBF5F7] flex justify-end gap-3 shrink-0">
                <button
                  type="button"
                  disabled={isSavingProduct}
                  onClick={() => setIsProductModalOpen(false)}
                  className="px-4 py-2 text-xs text-[#7A4E63] hover:text-[#592B40] disabled:opacity-50 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSavingProduct || isCompressingProductImage || Boolean(compressingShadeId)}
                  className="px-6 py-2.5 btn-dulzara-primary font-medium text-xs rounded-full transition-all shadow-xs flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                >
                  {isSavingProduct ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Guardando en base de datos...</span>
                    </>
                  ) : (
                    <span>{editingProduct ? 'Actualizar Producto' : 'Crear Producto'}</span>
                  )}
                </button>
              </div>

            </form>

          </div>
        </div>
      )}

      {/* MODAL 1: Confirm Order Deletion */}
      {orderToDelete && (
        <div className="fixed inset-0 z-50 overflow-hidden bg-[#592B40]/55 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div className="fixed inset-0" onClick={() => !isDeletingOrder && setOrderToDelete(null)} />
          <div className="relative w-full max-w-md max-h-[90dvh] overflow-y-auto bg-[#FFFDFB] rounded-3xl shadow-2xl border border-[#A6203F]/25 z-10 animate-in fade-in zoom-in-95 duration-150">
            <div className="p-6 text-center space-y-4">
              <div className="w-14 h-14 bg-[#FDF0F3] text-[#A6203F] rounded-full flex items-center justify-center mx-auto border border-[#A6203F]/30 shadow-xs">
                <Trash2 className="w-6 h-6" />
              </div>
              
              <div>
                <h3 className="text-base font-bold text-[#592B40]">
                  ¿Eliminar pedido del historial?
                </h3>
                <p className="text-xs text-[#7A4E63] mt-1">
                  Esta acción eliminará el registro del pedido del historial sin modificar ni alterar el stock actual de tus productos. No se puede revertir.
                </p>
              </div>

              <div className="p-4 bg-[#FBF5F7] rounded-2xl border border-[#DEC0CA]/50 text-left text-xs space-y-2">
                <div className="flex justify-between items-center">
                  <span className="text-[#7A4E63]">Referencia:</span>
                  <span className="font-mono font-bold text-[#592B40] bg-[#F7ECEF]/50 px-2 py-0.5 rounded-md">
                    #{orderToDelete.id}
                  </span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-[#7A4E63]">Cliente:</span>
                  <span className="font-semibold text-[#592B40]">{orderToDelete.customerName}</span>
                </div>
                <div className="flex justify-between items-center pt-1 border-t border-[#DEC0CA]/35">
                  <span className="text-[#7A4E63]">Total:</span>
                  <span className="font-bold text-[#A84B68] tabular-nums">{formatCOP(orderToDelete.total)}</span>
                </div>
              </div>

              <div className="flex items-center gap-3 pt-2">
                <button
                  type="button"
                  disabled={isDeletingOrder}
                  onClick={() => setOrderToDelete(null)}
                  className="flex-1 py-2.5 px-4 rounded-xl text-xs font-semibold text-[#592B40] bg-[#F7ECEF]/60 hover:bg-[#F7ECEF] transition-colors disabled:opacity-50"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={isDeletingOrder}
                  onClick={handleConfirmDeleteOrder}
                  className="flex-1 py-2.5 px-4 rounded-xl text-xs font-semibold text-white bg-[#A6203F] hover:bg-[#8C1A35] transition-colors shadow-xs flex items-center justify-center gap-1.5 disabled:opacity-50"
                >
                  {isDeletingOrder ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Eliminando...</span>
                    </>
                  ) : (
                    <>
                      <Trash2 className="w-4 h-4" />
                      <span>Sí, eliminar</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 2: Confirm Product Deletion */}
      {productToDelete && (
        <div className="fixed inset-0 z-50 overflow-hidden bg-[#592B40]/55 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div className="fixed inset-0" onClick={() => !isDeletingProduct && setProductToDelete(null)} />
          <div className="relative w-full max-w-md max-h-[90dvh] overflow-y-auto bg-[#FFFDFB] rounded-3xl shadow-2xl border border-[#A6203F]/25 z-10 animate-in fade-in zoom-in-95 duration-150">
            <div className="p-6 text-center space-y-4">
              <div className="w-14 h-14 bg-[#FDF0F3] text-[#A6203F] rounded-full flex items-center justify-center mx-auto border border-[#A6203F]/30 shadow-xs">
                <Trash2 className="w-6 h-6" />
              </div>

              <div>
                <h3 className="text-base font-bold text-[#592B40]">
                  ¿Eliminar producto del catálogo?
                </h3>
                <p className="text-xs text-[#7A4E63] mt-1">
                  Se eliminará <span className="font-semibold text-[#592B40]">"{productToDelete.name}"</span> de la tienda y del inventario en Firestore.
                </p>
              </div>

              <div className="flex items-center gap-3 pt-2">
                <button
                  type="button"
                  disabled={isDeletingProduct}
                  onClick={() => setProductToDelete(null)}
                  className="flex-1 py-2.5 px-4 rounded-xl text-xs font-semibold text-[#592B40] bg-[#F7ECEF]/60 hover:bg-[#F7ECEF] transition-colors disabled:opacity-50"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={isDeletingProduct}
                  onClick={handleConfirmDeleteProduct}
                  className="flex-1 py-2.5 px-4 rounded-xl text-xs font-semibold text-white bg-[#A6203F] hover:bg-[#8C1A35] transition-colors shadow-xs flex items-center justify-center gap-1.5 disabled:opacity-50"
                >
                  {isDeletingProduct ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Eliminando...</span>
                    </>
                  ) : (
                    <>
                      <Trash2 className="w-4 h-4" />
                      <span>Eliminar producto</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 3: Confirm Reset Catalog */}
      {showResetCatalogModal && (
        <div className="fixed inset-0 z-50 overflow-hidden bg-[#592B40]/55 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div className="fixed inset-0" onClick={() => !isResettingCatalog && setShowResetCatalogModal(false)} />
          <div className="relative w-full max-w-md max-h-[90dvh] overflow-y-auto bg-[#FFFDFB] rounded-3xl shadow-2xl border border-amber-100 z-10 animate-in fade-in zoom-in-95 duration-150">
            <div className="p-6 text-center space-y-4">
              <div className="w-14 h-14 bg-amber-50 text-amber-700 rounded-full flex items-center justify-center mx-auto border border-amber-200 shadow-xs">
                <RotateCcw className="w-6 h-6" />
              </div>

              <div>
                <h3 className="text-base font-bold text-[#592B40]">
                  ¿Restablecer catálogo oficial?
                </h3>
                <p className="text-xs text-[#7A4E63] mt-1">
                  Esta acción restaurará los 10 productos de belleza predeterminados de Dulzara con sus stocks y descripciones iniciales.
                </p>
              </div>

              <div className="flex items-center gap-3 pt-2">
                <button
                  type="button"
                  disabled={isResettingCatalog}
                  onClick={() => setShowResetCatalogModal(false)}
                  className="flex-1 py-2.5 px-4 rounded-xl text-xs font-semibold text-[#592B40] bg-[#F7ECEF]/60 hover:bg-[#F7ECEF] transition-colors disabled:opacity-50"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={isResettingCatalog}
                  onClick={handleConfirmResetCatalog}
                  className="flex-1 py-2.5 px-4 rounded-xl text-xs font-semibold text-white bg-amber-600 hover:bg-amber-700 transition-colors shadow-xs flex items-center justify-center gap-1.5 disabled:opacity-50"
                >
                  {isResettingCatalog ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Restableciendo...</span>
                    </>
                  ) : (
                    <>
                      <RotateCcw className="w-4 h-4" />
                      <span>Restablecer</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

    </div>
  );
};
