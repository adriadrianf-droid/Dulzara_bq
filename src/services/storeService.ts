import { isBase64DataUrl, uploadToCloudinary } from '../utils/imageStorage';
import {
  Product,
  Brand,
  CategoryItem,
  SubcategoryItem,
  OFFICIAL_CATEGORIES,
  Order,
  CustomerInfo,
  StoreSettings,
  OrderStatus,
  SelectedShade,
  ProductShade,
  ProductSource,
  SupplierAvailabilityStatus,
  ProductInventoryRecord,
  CatalogAvailability,
} from '../types/store';
import {
  isCatalogProductAvailable,
  isCatalogShadeAvailable,
  getMaxOrderQuantity,
  mapSupplierStatusToCatalogAvailability,
  resolveOrderItemSource,
} from '../utils/availability';
import { authService } from './authService';
import { getFirestoreSdk } from './lazyFirestore';
import {
  pendingOrderQueue,
  SafeStorage,
  classifyOrderError,
  RawCheckoutItem,
} from './pendingOrderQueue';

export interface ProductInventoryInput {
  source: ProductSource;
  supplierStatus?: SupplierAvailabilityStatus;
  supplierCost?: number;
}

export type AdminTabKey =
  | 'pedidos'
  | 'productos'
  | 'categorias'
  | 'marcas'
  | 'configuracion';

export interface OrdersSyncMeta {
  hasLoaded: boolean;
  lastSyncAt: number;
  totalLoaded: number;
  lastDeltaCount: number;
  lastMode: 'none' | 'full' | 'incremental';
}

const LEGACY_DELETED_IDS = new Set([
  'prod-001',
  'prod-002',
  'prod-003',
  'prod-004',
  'prod-005',
  'prod-006',
  'prod-007',
  'prod-008',
  'prod-009',
  'prod-010',
]);

const safeLocalStorage = new SafeStorage();
const safeSessionStorage = new SafeStorage(
  typeof window !== 'undefined'
    ? (() => {
        try {
          return window.sessionStorage;
        } catch {
          return null;
        }
      })()
    : null
);

export function computeProductStock(
  shades?: ProductShade[],
  fallbackStock?: number
): number {
  if (Array.isArray(shades) && shades.length > 0) {
    return shades.reduce((sum, s) => sum + Math.max(0, Number(s.stock) || 0), 0);
  }
  return Math.max(0, Number(fallbackStock) || 0);
}

export const DEFAULT_HERO_SETTINGS = {
  heroKicker: '✦ BIENVENIDA A TU LUGAR FELIZ',
  heroTitle: 'Brilla a tu manera, nosotros ponemos la magia.',
  heroSubtitle: 'Maquillaje y cuidado personal elegido con amor para resaltar lo linda que eres. Arma tu bolsita a tu ritmo y pide fácil por WhatsApp.',
  heroBadgeText: '',
  heroButtonText: 'Explorar Catálogo ✦',
  heroImageUrl: '/assets/aistudio/dulzara_hero_current.jpg',
};

export const DEFAULT_SETTINGS: StoreSettings = {
  brandName: 'DULZARA',
  whatsappNumber: '573122568522',
  freeShippingThreshold: 80000,
  standardShippingCost: 10000,
  barranquillaShippingCost: 10000,
  soledadShippingCost: 10000,
  instagramHandle: '@dulzara_bq',
  contactEmail: 'contacto@dulzara.com',
  cityOrigin: 'Barranquilla Atlántico, Colombia',
  ...DEFAULT_HERO_SETTINGS,
};

export function normalizeStoreSettings(raw?: Partial<StoreSettings>): StoreSettings {
  const merged = { ...DEFAULT_SETTINGS, ...(raw || {}) };
  const baseStandard =
    typeof merged.standardShippingCost === 'number' && Number.isFinite(merged.standardShippingCost)
      ? Math.max(0, merged.standardShippingCost)
      : DEFAULT_SETTINGS.standardShippingCost;
  const bqCost =
    typeof raw?.barranquillaShippingCost === 'number' && Number.isFinite(raw.barranquillaShippingCost)
      ? Math.max(0, raw.barranquillaShippingCost)
      : baseStandard;
  const solCost =
    typeof raw?.soledadShippingCost === 'number' && Number.isFinite(raw.soledadShippingCost)
      ? Math.max(0, raw.soledadShippingCost)
      : baseStandard;

  const safeFreeThreshold =
    typeof merged.freeShippingThreshold === 'number' &&
    Number.isFinite(merged.freeShippingThreshold)
      ? Math.max(0, merged.freeShippingThreshold)
      : Number.isFinite(Number(merged.freeShippingThreshold))
      ? Math.max(0, Number(merged.freeShippingThreshold))
      : DEFAULT_SETTINGS.freeShippingThreshold;

  return {
    ...merged,
    freeShippingThreshold: safeFreeThreshold,
    standardShippingCost: bqCost,
    barranquillaShippingCost: bqCost,
    soledadShippingCost: solCost,
  };
}

export function getCityShippingCost(settings: StoreSettings, city?: string): number {
  const normalizedCity = (city || '').trim().toLowerCase();
  if (normalizedCity === 'soledad') {
    return typeof settings.soledadShippingCost === 'number' && Number.isFinite(settings.soledadShippingCost)
      ? Math.max(0, settings.soledadShippingCost)
      : Math.max(0, settings.standardShippingCost || 0);
  }
  return typeof settings.barranquillaShippingCost === 'number' && Number.isFinite(settings.barranquillaShippingCost)
    ? Math.max(0, settings.barranquillaShippingCost)
    : Math.max(0, settings.standardShippingCost || 0);
}

export function normalizeCategory(cat: string): string {
  switch (cat) {
    case 'Rostro':
    case 'maquillaje':
      return 'Rostro';
    case 'Ojos y Cejas':
    case 'ojos':
      return 'Ojos y Cejas';
    case 'Labios':
    case 'labios':
      return 'Labios';
    case 'Skincare y Cuidado':
    case 'skincare':
    case 'cuidado-corporal':
      return 'Skincare y Cuidado';
    case 'Kits y Accesorios':
    case 'accesorios':
      return 'Kits y Accesorios';
    default:
      return cat || 'Rostro';
  }
}

/**
 * Recursively strips `undefined` properties from objects and arrays before writing to Firestore,
 * preventing FirebaseError: Unsupported field value: undefined.
 */
function sanitizeForFirestore<T>(value: T): T {
  if (Array.isArray(value)) {
    return value
      .filter((item) => item !== undefined)
      .map((item) => sanitizeForFirestore(item)) as unknown as T;
  }
  if (value !== null && typeof value === 'object') {
    const cleaned: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        cleaned[k] = sanitizeForFirestore(v);
      }
    }
    return cleaned as T;
  }
  return value;
}

function slugifyText(text: string): string {
  return String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}

function normalizeBrand(b: Brand): Brand {
  const cleanName = String(b.name || '').trim();
  const cleanSlug = slugifyText(b.slug || cleanName) || b.id;
  const normalized: Brand = {
    id: b.id,
    name: cleanName,
    slug: cleanSlug,
    logoUrl: String(b.logoUrl || '').trim(),
    createdAt: b.createdAt || new Date().toISOString(),
    updatedAt: b.updatedAt || b.createdAt || new Date().toISOString(),
  };
  if (b.description && String(b.description).trim()) {
    normalized.description = String(b.description).trim();
  }
  return normalized;
}

function normalizeSubcategoryItem(sub: SubcategoryItem, index: number): SubcategoryItem {
  const cleanName = String(sub.name || '').trim();
  const cleanSlug = slugifyText(sub.slug || cleanName) || sub.id || `sub-${index + 1}`;
  const normalized: SubcategoryItem = {
    id: sub.id || `sub-${cleanSlug}`,
    name: cleanName,
    slug: cleanSlug,
    order: typeof sub.order === 'number' && Number.isFinite(sub.order) ? Math.max(0, sub.order) : index,
  };
  if (sub.imageUrl && String(sub.imageUrl).trim()) {
    normalized.imageUrl = String(sub.imageUrl).trim();
  }
  return normalized;
}

function normalizeCategoryItem(cat: CategoryItem, index: number): CategoryItem {
  const cleanName = String(cat.name || '').trim();
  const cleanSlug = slugifyText(cat.slug || cleanName) || cat.id || `cat-${index + 1}`;
  const rawSubs = Array.isArray(cat.subcategories) ? cat.subcategories : [];
  const normalizedSubs = rawSubs
    .filter((s) => s && s.name && String(s.name).trim())
    .map((s, idx) => normalizeSubcategoryItem(s, idx))
    .sort((a, b) => a.order - b.order);

  const normalized: CategoryItem = {
    id: cat.id || `cat-${cleanSlug}`,
    name: cleanName,
    slug: cleanSlug,
    order: typeof cat.order === 'number' && Number.isFinite(cat.order) ? Math.max(0, cat.order) : index,
    subcategories: normalizedSubs,
    createdAt: cat.createdAt || new Date().toISOString(),
    updatedAt: cat.updatedAt || cat.createdAt || new Date().toISOString(),
  };
  if (cat.description && String(cat.description).trim()) {
    normalized.description = String(cat.description).trim();
  }
  if (cat.imageUrl && String(cat.imageUrl).trim()) {
    normalized.imageUrl = String(cat.imageUrl).trim();
  }
  return normalized;
}

function buildFallbackDefaultCategories(products: Product[]): CategoryItem[] {
  const seenLower = new Set<string>();
  const names: string[] = [];

  for (const official of OFFICIAL_CATEGORIES) {
    const trimmed = official.trim();
    const key = trimmed.toLowerCase();
    if (trimmed && !seenLower.has(key)) {
      seenLower.add(key);
      names.push(trimmed);
    }
  }

  for (const prod of products) {
    const trimmed = String(prod.category || '').trim();
    const key = trimmed.toLowerCase();
    if (trimmed && trimmed !== 'General' && !seenLower.has(key)) {
      seenLower.add(key);
      names.push(trimmed);
    }
  }

  const now = new Date().toISOString();
  return names.map((name, idx) => {
    const slug = slugifyText(name) || `categoria-${idx + 1}`;
    return {
      id: `cat-${slug}`,
      name,
      slug,
      order: idx,
      subcategories: [],
      createdAt: now,
      updatedAt: now,
    };
  });
}

function cleanGalleryImages(images?: string[], mainImageUrl?: string): string[] | undefined {
  if (!Array.isArray(images)) return undefined;
  const mainTrimmed = String(mainImageUrl || '').trim();
  const seen = new Set<string>();
  if (mainTrimmed) seen.add(mainTrimmed);
  const result: string[] = [];
  for (const img of images) {
    const trimmed = String(img || '').trim();
    if (trimmed && !seen.has(trimmed)) {
      seen.add(trimmed);
      result.push(trimmed);
      if (result.length >= 5) break;
    }
  }
  return result.length > 0 ? result : undefined;
}

function stripPrivateInventoryFields<T extends Record<string, unknown>>(obj: T): T {
  const cleaned = { ...obj };
  delete cleaned.source;
  delete cleaned.supplierStatus;
  delete cleaned.supplierCost;
  delete cleaned.supplierName;
  delete cleaned.physicalStockBackup;
  return cleaned;
}

function normalizeProductWithShades(p: Product): Product {
  const safeBase = stripPrivateInventoryFields(p as unknown as Record<string, unknown>) as unknown as Product;
  const hasShades = Array.isArray(safeBase.shades) && safeBase.shades.length > 0;
  const isRecognized = Boolean(safeBase.isRecognizedBrand && safeBase.brandId);
  const availability: CatalogAvailability | undefined =
    safeBase.catalogAvailability === 'available' ||
    safeBase.catalogAvailability === 'unavailable' ||
    safeBase.catalogAvailability === 'in_stock'
      ? safeBase.catalogAvailability
      : undefined;

  const isNonPhysicalMode = availability === 'available' || availability === 'unavailable';
  const cleanedGallery = cleanGalleryImages(safeBase.galleryImages, safeBase.imageUrl);
  const normalized: Product = {
    ...safeBase,
    category: normalizeCategory(safeBase.category),
    variantType: safeBase.variantType || 'tono',
    isRecognizedBrand: isRecognized,
    ...(availability ? { catalogAvailability: availability } : {}),
    stock: isNonPhysicalMode
      ? 0
      : hasShades
      ? computeProductStock(safeBase.shades, safeBase.stock)
      : Math.max(0, Number(safeBase.stock) || 0),
  };
  if (isRecognized && safeBase.brandId) {
    normalized.brandId = safeBase.brandId;
  } else {
    delete normalized.brandId;
  }
  if (safeBase.categoryId && String(safeBase.categoryId).trim()) {
    normalized.categoryId = String(safeBase.categoryId).trim();
  } else {
    delete normalized.categoryId;
  }
  if (safeBase.subcategory && String(safeBase.subcategory).trim()) {
    normalized.subcategory = String(safeBase.subcategory).trim();
  } else {
    delete normalized.subcategory;
  }
  if (safeBase.subcategoryId && String(safeBase.subcategoryId).trim()) {
    normalized.subcategoryId = String(safeBase.subcategoryId).trim();
  } else {
    delete normalized.subcategoryId;
  }
  if (cleanedGallery) {
    normalized.galleryImages = cleanedGallery;
  } else {
    delete normalized.galleryImages;
  }
  return normalized;
}

function normalizeInventoryRecord(
  productId: string,
  raw?: Partial<ProductInventoryRecord>
): ProductInventoryRecord {
  const source: ProductSource =
    raw?.source === 'la_cosmetics' ? 'la_cosmetics' : 'nuestro_stock';
  const record: ProductInventoryRecord = {
    productId,
    source,
    updatedAt: raw?.updatedAt || new Date().toISOString(),
  };

  if (source === 'la_cosmetics') {
    record.supplierStatus =
      raw?.supplierStatus === 'agotado_temporal' ||
      raw?.supplierStatus === 'pendiente_confirmacion' ||
      raw?.supplierStatus === 'disponible'
        ? raw.supplierStatus
        : 'disponible';
    if (
      typeof raw?.supplierCost === 'number' &&
      Number.isFinite(raw.supplierCost) &&
      raw.supplierCost >= 0
    ) {
      record.supplierCost = Math.round(raw.supplierCost);
    }
    if (
      typeof raw?.physicalStockBackup === 'number' &&
      Number.isFinite(raw.physicalStockBackup) &&
      raw.physicalStockBackup >= 0
    ) {
      record.physicalStockBackup = Math.round(raw.physicalStockBackup);
    }
  } else if (
    typeof raw?.supplierCost === 'number' &&
    Number.isFinite(raw.supplierCost) &&
    raw.supplierCost >= 0
  ) {
    record.supplierCost = Math.round(raw.supplierCost);
  }

  return record;
}

interface CatalogApiResponse {
  ok?: boolean;
  version?: number;
  checksum?: string;
  fetchedAt?: number;
  generatedAt?: string;
  products?: Product[];
  brands?: Brand[];
  categories?: CategoryItem[];
  settings?: Partial<StoreSettings> | null;
}

class StoreService {
  private cachedProducts: Product[] = [];
  private cachedBrands: Brand[] = [];
  private hasLoadedBrands = false;
  private cachedCategories: CategoryItem[] = [];
  private hasFirestoreCategories = false;
  // Admin-only private inventory map — kept strictly in memory for authenticated admin sessions
  private cachedInventory: Record<string, ProductInventoryRecord> = {};
  private cachedOrders: Order[] = [];
  private cachedSettings: StoreSettings = { ...DEFAULT_SETTINGS };
  private productListeners: ((products: Product[]) => void)[] = [];
  private brandListeners: ((brands: Brand[]) => void)[] = [];
  private categoryListeners: ((categories: CategoryItem[]) => void)[] = [];
  private inventoryListeners: ((inventory: Record<string, ProductInventoryRecord>) => void)[] = [];
  private orderListeners: ((orders: Order[]) => void)[] = [];
  private settingsListeners: ((settings: StoreSettings) => void)[] = [];
  private lastAdminSyncAt = 0;
  private lastOrdersSyncAt = 0;
  private lastOrdersDeltaCount = 0;
  private lastOrdersSyncMode: 'none' | 'full' | 'incremental' = 'none';
  private ordersWatermarkIso = '';
  private ordersServerCount = -1;
  private ordersHasLegacyWithoutUpdatedAt = false;
  private hasLoadedOrdersInSession = false;
  private adminSyncInflight: Promise<void> | null = null;
  private ordersSyncInflight: Promise<Order[]> | null = null;
  private tabSyncInflight: Partial<Record<AdminTabKey, Promise<void>>> = {};
  private pendingOrderFlushInflight: Promise<void> | null = null;
  private catalogRevalidateTimer: ReturnType<typeof setTimeout> | null = null;
  private isInitialized = false;

  constructor() {
    this.loadFromLocalStorage();
    this.initCatalogSync();
    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => {
        void this.flushPendingOrders();
      });
      void this.flushPendingOrders();
    }
  }

  private dedupeById<T extends { id: string }>(items: T[]): T[] {
    const seen = new Set<string>();
    const result: T[] = [];
    for (const item of items) {
      if (!item || !item.id || seen.has(item.id)) continue;
      seen.add(item.id);
      result.push(item);
    }
    return result;
  }

  private loadFromLocalStorage() {
    // 1. Settings
    try {
      const storedSettings = safeLocalStorage.getItem('dulzara_settings_v1');
      if (storedSettings) {
        this.cachedSettings = normalizeStoreSettings(JSON.parse(storedSettings));
        if (
          !this.cachedSettings.heroButtonText ||
          this.cachedSettings.heroButtonText.includes('favoritos') ||
          this.cachedSettings.heroButtonText === 'Explorar Catálogo'
        ) {
          this.cachedSettings.heroButtonText = 'Explorar Catálogo ✦';
        }
        if (
          this.cachedSettings.heroImageUrl &&
          this.cachedSettings.heroImageUrl.includes('images.unsplash.com/photo-1522337360788')
        ) {
          this.cachedSettings.heroImageUrl = DEFAULT_HERO_SETTINGS.heroImageUrl;
        }
      }
    } catch {
      this.cachedSettings = { ...DEFAULT_SETTINGS };
    }

    // 2. Products (never load legacy deleted demo products prod-001..prod-010)
    // Note: No eager static import of catalogSnapshot.ts (~1.68 MB saved from initial JS bundle!).
    // Cold visitors immediately hydrate from /api/catalog or /catalog-backup.json, with lazy JS snapshot fallback.
    try {
      const storedProducts = safeLocalStorage.getItem('dulzara_products_v1');
      if (storedProducts) {
        const parsed = JSON.parse(storedProducts);
        if (Array.isArray(parsed)) {
          const validStored = parsed.filter(
            (p: Product) => p && p.id && !LEGACY_DELETED_IDS.has(p.id)
          );
          if (validStored.length > 0) {
            this.cachedProducts = this.dedupeById(
              validStored.map((p: Product) => normalizeProductWithShades(p))
            );
          }
        }
      }
    } catch {
      this.cachedProducts = [];
    }

    // 3. Orders — strictly admin-only; never loaded or persisted as public shopper PII in localStorage
    this.cachedOrders = [];
    this.cachedInventory = {};
    safeLocalStorage.removeItem('dulzara_orders_v1');

    // 4. Brands (only authentic brands saved from Admin Panel)
    try {
      const storedBrands = safeLocalStorage.getItem('dulzara_brands_v1');
      if (storedBrands) {
        const parsed = JSON.parse(storedBrands);
        if (Array.isArray(parsed)) {
          this.cachedBrands = this.dedupeById(
            parsed
              .filter((b: Brand) => b && b.id && b.name)
              .map((b: Brand) => normalizeBrand(b))
          ).sort((a, b) => a.name.localeCompare(b.name, 'es', { sensitivity: 'base' }));
        }
      }
    } catch {
      this.cachedBrands = [];
    }

    // 5. Categories (custom categories persisted in Firestore)
    try {
      const storedCategories = safeLocalStorage.getItem('dulzara_categories_v1');
      if (storedCategories) {
        const parsed = JSON.parse(storedCategories);
        if (Array.isArray(parsed) && parsed.length > 0) {
          this.cachedCategories = this.dedupeById(
            parsed
              .filter((c: CategoryItem) => c && c.id && c.name)
              .map((c: CategoryItem, idx: number) => normalizeCategoryItem(c, idx))
          ).sort((a, b) => a.order - b.order);
          this.hasFirestoreCategories = true;
        }
      }
    } catch {
      this.cachedCategories = [];
      this.hasFirestoreCategories = false;
    }
  }

  private saveProductsToLocalStorage() {
    safeLocalStorage.setItem('dulzara_products_v1', JSON.stringify(this.cachedProducts));
  }

  private saveBrandsToLocalStorage() {
    safeLocalStorage.setItem('dulzara_brands_v1', JSON.stringify(this.cachedBrands));
  }

  private saveCategoriesToLocalStorage() {
    if (this.hasFirestoreCategories && this.cachedCategories.length > 0) {
      safeLocalStorage.setItem('dulzara_categories_v1', JSON.stringify(this.cachedCategories));
    } else {
      safeLocalStorage.removeItem('dulzara_categories_v1');
    }
  }

  private applyProductsList(rawItems: Product[], options?: { allowEmpty?: boolean }) {
    const list: Product[] = [];
    for (const rawItem of rawItems) {
      if (rawItem && rawItem.id && !LEGACY_DELETED_IDS.has(rawItem.id)) {
        list.push(normalizeProductWithShades(rawItem));
      }
    }
    // Integrity guard: never overwrite an existing valid catalog with an accidentally empty payload
    if (list.length === 0 && !options?.allowEmpty && this.cachedProducts.length > 0) {
      return;
    }
    const uniqueProducts = this.dedupeById(list).sort((a, b) => {
      const tA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
      const tB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
      return tB - tA;
    });
    this.cachedProducts = uniqueProducts;
    this.saveProductsToLocalStorage();
    this.notifyProductListeners();
    if (!this.hasFirestoreCategories) {
      this.notifyCategoryListeners();
    }
  }

  private applyBrandsList(rawBrands: Brand[]) {
    const list: Brand[] = [];
    for (const rawBrand of rawBrands) {
      if (rawBrand && rawBrand.id && rawBrand.name) {
        list.push(normalizeBrand(rawBrand));
      }
    }
    const uniqueBrands = this.dedupeById(list).sort((a, b) =>
      a.name.localeCompare(b.name, 'es', { sensitivity: 'base' })
    );
    this.cachedBrands = uniqueBrands;
    this.hasLoadedBrands = true;
    this.saveBrandsToLocalStorage();
    this.notifyBrandListeners();
  }

  private applyCategoriesList(rawCategories: CategoryItem[]) {
    const list: CategoryItem[] = [];
    for (const rawCat of rawCategories) {
      if (rawCat && rawCat.id && rawCat.name) {
        list.push(normalizeCategoryItem(rawCat, list.length));
      }
    }
    const uniqueCategories = this.dedupeById(list).sort((a, b) => a.order - b.order);
    this.cachedCategories = uniqueCategories;
    this.hasFirestoreCategories = uniqueCategories.length > 0;
    this.saveCategoriesToLocalStorage();
    this.notifyCategoryListeners();
  }

  private applySettingsDoc(rawSettings: Partial<StoreSettings> | null | undefined) {
    if (!rawSettings || typeof rawSettings !== 'object') return;
    this.cachedSettings = normalizeStoreSettings(rawSettings);
    safeLocalStorage.setItem('dulzara_settings_v1', JSON.stringify(this.cachedSettings));
    this.notifySettingsListeners();
  }

  private markCatalogSyncedNow() {
    safeLocalStorage.setItem('dulzara_catalog_synced_at', String(Date.now()));
  }

  private getStoredCatalogVersion(): number {
    const raw = safeLocalStorage.getItem('dulzara_catalog_version');
    const parsed = raw ? Number(raw) : 0;
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  }

  private setStoredCatalogVersion(version: number) {
    if (Number.isFinite(version) && version > 0) {
      safeLocalStorage.setItem('dulzara_catalog_version', String(version));
    }
  }

  private markLocalAdminWriteNow() {
    safeLocalStorage.setItem('dulzara_local_admin_write_at', String(Date.now()));
  }

  private getLocalAdminWriteAt(): number {
    const raw = safeLocalStorage.getItem('dulzara_local_admin_write_at');
    if (!raw) return 0;
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  }

  private isLocalCatalogFresh(maxAgeMs: number): boolean {
    const raw = safeLocalStorage.getItem('dulzara_catalog_synced_at');
    if (!raw) return false;
    const syncedAt = Number(raw);
    if (!Number.isFinite(syncedAt) || syncedAt <= 0) return false;
    return Date.now() - syncedAt < maxAgeMs;
  }

  /**
   * Coalesced controlled cache invalidation & persistent backup trigger after admin writes.
   * Waits 8s so rapid multi-product edits coalesce into a single lightweight revalidation.
   */
  private scheduleCatalogRevalidation() {
    if (typeof window === 'undefined') return;
    if (this.catalogRevalidateTimer) {
      clearTimeout(this.catalogRevalidateTimer);
    }
    this.catalogRevalidateTimer = setTimeout(() => {
      this.catalogRevalidateTimer = null;
      void this.triggerServerCatalogRevalidation();
    }, 8000);
  }

  private async triggerServerCatalogRevalidation(): Promise<void> {
    if (!authService.getCurrentUser()) return;
    try {
      // 1. Touch settings/store with an already-allowed field so Firestore's built-in `updateTime`
      // advances immediately (compatible with both currently deployed and updated firestore.rules).
      const { db, doc, setDoc } = await getFirestoreSdk();
      await setDoc(
        doc(db, 'settings', 'store'),
        { brandName: this.cachedSettings.brandName || 'DULZARA' },
        { merge: true }
      );
    } catch {
      // Non-fatal: server revalidation still proceeds below
    }

    try {
      const idToken = await authService.getIdToken();
      if (!idToken || typeof fetch !== 'function') return;
      await fetch('/api/catalog-revalidate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ trigger: 'admin_mutation' }),
      });
    } catch {
      // Non-fatal in local dev where /api/catalog-revalidate does not exist
    }
  }

  /**
   * Loads the public storefront catalog with ultra-low Firestore Read Unit usage
   * and multi-tier outage resilience:
   * 1. 5-minute client fast-reuse cache when products & brands are already present.
   * 2. Vercel Edge-cached `/api/catalog` with ETag (`304 Not Modified`) — 0 RU per shopper.
   * 3. Static CDN persistent backup `/catalog-backup.json` — works for cold-start shoppers
   *    even if BOTH Firestore AND Vercel serverless functions fail simultaneously.
   * 4. Lazy Base64-free JS snapshot (`import('../data/catalogSnapshot')`) as emergency last resort.
   * 5. Bounded paginated Firestore SDK fallback ONLY when `/api/catalog` returns 404 (local dev).
   */
  private async initCatalogSync() {
    if (this.isInitialized) return;
    this.isInitialized = true;

    authService.onAuthChanged((adminUser) => {
      if (!adminUser) {
        this.clearAdminPrivateData();
      }
    });

    await this.syncPublicCatalog();
  }

  private applyValidatedCatalogPayload(
    data: CatalogApiResponse,
    options?: { allowOlderFallback?: boolean }
  ): boolean {
    if (!data || !Array.isArray(data.products) || data.products.length === 0) {
      return false;
    }

    // Integrity check: never let an older snapshot overwrite a newer local admin edit or newer catalog version
    const localAdminWriteAt = this.getLocalAdminWriteAt();
    const payloadTimestamp =
      typeof data.fetchedAt === 'number' && data.fetchedAt > 0
        ? data.fetchedAt
        : data.generatedAt
        ? new Date(data.generatedAt).getTime() || 0
        : 0;
    if (
      localAdminWriteAt > 0 &&
      payloadTimestamp > 0 &&
      payloadTimestamp < localAdminWriteAt &&
      this.cachedProducts.length > 0
    ) {
      this.hasLoadedBrands = true;
      this.notifyBrandListeners();
      return true;
    }

    const storedVersion = this.getStoredCatalogVersion();
    const incomingVersion = typeof data.version === 'number' ? data.version : 0;
    if (
      !options?.allowOlderFallback &&
      storedVersion > 0 &&
      incomingVersion > 0 &&
      incomingVersion < storedVersion &&
      this.cachedProducts.length > 0
    ) {
      this.hasLoadedBrands = true;
      this.notifyBrandListeners();
      return true;
    }

    this.applyProductsList(data.products);
    if (Array.isArray(data.brands)) {
      this.applyBrandsList(data.brands);
    }
    if (Array.isArray(data.categories)) {
      this.applyCategoriesList(data.categories);
    }
    if (data.settings) {
      this.applySettingsDoc(data.settings);
    }
    if (incomingVersion > 0) {
      this.setStoredCatalogVersion(incomingVersion);
    }
    this.markCatalogSyncedNow();
    return true;
  }

  private fetchCatalogFromUrl(
    url: string,
    timeoutMs = 8000,
    options?: { sendEtag?: boolean; allowOlderFallback?: boolean }
  ): Promise<'loaded' | 'unavailable' | 'missing'> {
    if (typeof window === 'undefined' || typeof fetch !== 'function') {
      return Promise.resolve('missing');
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (options?.sendEtag && this.cachedProducts.length > 0) {
      const savedEtag = safeLocalStorage.getItem('dulzara_catalog_etag');
      if (savedEtag) {
        headers['If-None-Match'] = savedEtag;
      }
    }

    return fetch(url, {
      method: 'GET',
      headers,
      signal: controller.signal,
    })
      .then(async (res): Promise<'loaded' | 'unavailable' | 'missing'> => {
        clearTimeout(timer);

        if (res.status === 304 && this.cachedProducts.length > 0) {
          this.hasLoadedBrands = true;
          this.notifyBrandListeners();
          this.markCatalogSyncedNow();
          return 'loaded';
        }

        const contentType = res.headers.get('content-type') || '';
        if (res.status === 404 || !contentType.includes('application/json')) {
          return 'missing';
        }

        if (!res.ok) {
          return 'unavailable';
        }

        const data = (await res.json()) as CatalogApiResponse;
        if (!data || (data.ok === false)) return 'unavailable';

        const applied = this.applyValidatedCatalogPayload(data, {
          allowOlderFallback: options?.allowOlderFallback,
        });
        if (!applied) return 'unavailable';

        const etag = res.headers.get('etag');
        if (etag && options?.sendEtag) {
          safeLocalStorage.setItem('dulzara_catalog_etag', etag);
        }
        return 'loaded';
      })
      .catch(() => {
        clearTimeout(timer);
        return 'missing';
      });
  }

  private async fetchStaticCatalogBackup(): Promise<boolean> {
    const status = await this.fetchCatalogFromUrl('/catalog-backup.json', 6000, {
      allowOlderFallback: this.cachedProducts.length === 0,
    });
    return status === 'loaded';
  }

  private async loadLazyCatalogSnapshotFallback(): Promise<boolean> {
    if (this.cachedProducts.length > 0) {
      this.hasLoadedBrands = true;
      this.notifyBrandListeners();
      return true;
    }
    try {
      const snap = await import('../data/catalogSnapshot');
      if (Array.isArray(snap.INITIAL_PRODUCTS) && snap.INITIAL_PRODUCTS.length > 0) {
        this.applyProductsList(snap.INITIAL_PRODUCTS);
      }
      if (Array.isArray(snap.INITIAL_BRANDS) && snap.INITIAL_BRANDS.length > 0 && this.cachedBrands.length === 0) {
        this.applyBrandsList(snap.INITIAL_BRANDS);
      } else {
        this.hasLoadedBrands = true;
        this.notifyBrandListeners();
      }
      if (
        Array.isArray(snap.INITIAL_CATEGORIES) &&
        snap.INITIAL_CATEGORIES.length > 0 &&
        !this.hasFirestoreCategories
      ) {
        this.applyCategoriesList(snap.INITIAL_CATEGORIES);
      }
      if (snap.INITIAL_SETTINGS) {
        this.applySettingsDoc(snap.INITIAL_SETTINGS);
      }
      return this.cachedProducts.length > 0;
    } catch {
      this.hasLoadedBrands = true;
      this.notifyBrandListeners();
      return false;
    }
  }

  private async fetchCatalogFromCdnApi(): Promise<'loaded' | 'unavailable' | 'missing'> {
    const sameOriginStatus = await this.fetchCatalogFromUrl('/api/catalog', 8000, {
      sendEtag: true,
    });
    if (sameOriginStatus === 'loaded' || sameOriginStatus === 'unavailable') {
      return sameOriginStatus;
    }

    const isProductionOrigin =
      typeof window !== 'undefined' &&
      window.location.origin === 'https://dulzara.vercel.app';
    if (!isProductionOrigin) {
      const prodCdnStatus = await this.fetchCatalogFromUrl(
        'https://dulzara.vercel.app/api/catalog',
        6000
      );
      if (prodCdnStatus === 'loaded') {
        return 'loaded';
      }
    }

    return 'missing';
  }

  private isFallbackCooldownActive(): boolean {
    const raw = safeSessionStorage.getItem('dulzara_sdk_fallback_at');
    if (!raw) return false;
    const ts = Number(raw);
    return Number.isFinite(ts) && Date.now() - ts < 3 * 60 * 1000;
  }

  private markFallbackAttempted() {
    safeSessionStorage.setItem('dulzara_sdk_fallback_at', String(Date.now()));
  }

  private async syncPublicCatalog(): Promise<void> {
    if (this.lastAdminSyncAt > 0) return;

    // 0. Short 5-minute client freshness guard so rapid reloads reuse localStorage instantly
    const CLIENT_FAST_REUSE_TTL_MS = 5 * 60 * 1000;
    if (
      this.isLocalCatalogFresh(CLIENT_FAST_REUSE_TTL_MS) &&
      this.cachedProducts.length > 0 &&
      this.cachedBrands.length > 0
    ) {
      this.hasLoadedBrands = true;
      this.notifyBrandListeners();
      return;
    }

    // 1. Prefer CDN-cached /api/catalog (0 Firestore Read Units per visitor)
    const cdnStatus = await this.fetchCatalogFromCdnApi();
    if (cdnStatus === 'loaded') return;

    // 2. Resilient static backup independent of Firestore AND Vercel serverless memory!
    // Works for brand-new cold shoppers with empty localStorage during a full Firebase outage.
    const backupLoaded = await this.fetchStaticCatalogBackup();
    if (backupLoaded) return;

    // If /api/catalog exists on Vercel but returned 503/unavailable (e.g. Firestore quota/outage),
    // NEVER unleash a public browser thundering herd against Firestore SDK. Use lazy snapshot fallback.
    if (cdnStatus === 'unavailable') {
      await this.loadLazyCatalogSnapshotFallback();
      return;
    }

    // 3. Bounded paginated Firestore SDK fallback ONLY when /api/catalog is missing (local Vite dev).
    const PUBLIC_SDK_TTL_MS = 60 * 60 * 1000;
    if (
      this.isLocalCatalogFresh(PUBLIC_SDK_TTL_MS) &&
      this.cachedProducts.length > 0 &&
      this.cachedBrands.length > 0
    ) {
      this.hasLoadedBrands = true;
      this.notifyBrandListeners();
      return;
    }

    if (this.isFallbackCooldownActive()) {
      await this.loadLazyCatalogSnapshotFallback();
      return;
    }
    this.markFallbackAttempted();

    if (this.lastAdminSyncAt > 0) return;

    try {
      const [productsRes, brandsRes, categoriesRes, settingsRes] = await Promise.allSettled([
        this.fetchAllCollectionPaginated<Product>('products'),
        this.fetchAllCollectionPaginated<Brand>('brands'),
        this.fetchAllCollectionPaginated<CategoryItem>('categories'),
        this.getDocServerFirst('settings', 'store'),
      ]);

      let anySuccess = false;

      if (productsRes.status === 'fulfilled' && productsRes.value.length > 0) {
        this.applyProductsList(productsRes.value);
        anySuccess = true;
      }

      if (brandsRes.status === 'fulfilled') {
        this.applyBrandsList(brandsRes.value);
        anySuccess = true;
      } else {
        this.hasLoadedBrands = true;
        this.notifyBrandListeners();
      }

      if (categoriesRes.status === 'fulfilled') {
        this.applyCategoriesList(categoriesRes.value);
        anySuccess = true;
      } else {
        this.notifyCategoryListeners();
      }

      if (settingsRes.status === 'fulfilled' && settingsRes.value.exists()) {
        this.applySettingsDoc(settingsRes.value.data() as Partial<StoreSettings>);
        anySuccess = true;
      }

      if (anySuccess) {
        this.markCatalogSyncedNow();
      }
    } catch {
      // Fall through to lazy emergency snapshot below
    }

    if (this.cachedProducts.length === 0) {
      await this.loadLazyCatalogSnapshotFallback();
    }
  }

  /**
   * Cursor-paginated collection reader using `orderBy(documentId())` + `startAfter(lastDoc)`.
   * Eliminates all 500/200 silent truncation caps and supports 1,000–10,000+ documents cleanly.
   */
  private async fetchAllCollectionPaginated<T extends object>(
    collectionName: string,
    options?: { pageSize?: number; serverFirst?: boolean; maxPages?: number }
  ): Promise<T[]> {
    const sdk = await getFirestoreSdk();
    const pageSize = Math.max(50, Math.min(500, options?.pageSize || 500));
    const maxPages = Math.max(1, Math.min(40, options?.maxPages || 20));
    const serverFirst = Boolean(options?.serverFirst);

    const results: T[] = [];
    let lastDocSnap:
      | import('firebase/firestore').QueryDocumentSnapshot<
          import('firebase/firestore').DocumentData
        >
      | null = null;

    for (let page = 0; page < maxPages; page++) {
      const q: import('firebase/firestore').Query<
        import('firebase/firestore').DocumentData
      > = lastDocSnap
        ? sdk.query(
            sdk.collection(sdk.db, collectionName),
            sdk.orderBy(sdk.documentId()),
            sdk.startAfter(lastDocSnap),
            sdk.limit(pageSize)
          )
        : sdk.query(
            sdk.collection(sdk.db, collectionName),
            sdk.orderBy(sdk.documentId()),
            sdk.limit(pageSize)
          );

      let snap: import('firebase/firestore').QuerySnapshot<
        import('firebase/firestore').DocumentData
      >;
      if (serverFirst) {
        try {
          snap = await sdk.getDocsFromServer(q);
        } catch {
          snap = await sdk.getDocs(q);
        }
      } else {
        snap = await sdk.getDocs(q);
      }

      if (snap.empty) break;

      snap.forEach((docSnap) => {
        const data = docSnap.data() as T & { id?: string };
        results.push({ ...data, id: data.id || docSnap.id } as T);
      });

      if (snap.docs.length < pageSize) break;
      lastDocSnap = snap.docs[snap.docs.length - 1];
    }

    return results;
  }

  /**
   * Reads a Firestore document directly from the server (bypassing stale IndexedDB cache)
   * and falls back to the standard SDK cache only when the browser is offline.
   */
  private async getDocServerFirst(collectionName: string, docId: string) {
    const sdk = await getFirestoreSdk();
    const docRef = sdk.doc(sdk.db, collectionName, docId);
    try {
      return await sdk.getDocFromServer(docRef);
    } catch {
      return await sdk.getDoc(docRef);
    }
  }

  private sortOrdersNewestFirst(list: Order[]): Order[] {
    return this.dedupeById(list).sort((a, b) => {
      const tA = a.createdAt ? new Date(a.createdAt).getTime() || 0 : 0;
      const tB = b.createdAt ? new Date(b.createdAt).getTime() || 0 : 0;
      if (tB !== tA) return tB - tA;
      // Deterministic tie-breaker by ID for simultaneous orders
      return String(b.id || '').localeCompare(String(a.id || ''));
    });
  }

  private computeMaxOrderWatermark(list: Order[]): {
    watermarkIso: string;
    hasLegacyWithoutUpdatedAt: boolean;
  } {
    let maxIso = '';
    let hasLegacy = false;
    for (const order of list) {
      if (!order.updatedAt) {
        hasLegacy = true;
      }
      const candidate = String(order.updatedAt || order.createdAt || '').trim();
      if (candidate && candidate > maxIso) {
        maxIso = candidate;
      }
    }
    return { watermarkIso: maxIso, hasLegacyWithoutUpdatedAt: hasLegacy };
  }

  hasLoadedAdminOrders(): boolean {
    return this.hasLoadedOrdersInSession;
  }

  getOrdersSyncMeta(): OrdersSyncMeta {
    return {
      hasLoaded: this.hasLoadedOrdersInSession,
      lastSyncAt: this.lastOrdersSyncAt,
      totalLoaded: this.cachedOrders.length,
      lastDeltaCount: this.lastOrdersDeltaCount,
      lastMode: this.lastOrdersSyncMode,
    };
  }

  /**
   * Clears loaded invoices from memory and returns to 0-read savings state.
   */
  hideAdminOrders(): void {
    this.cachedOrders = [];
    this.hasLoadedOrdersInSession = false;
    this.lastOrdersSyncAt = 0;
    this.lastOrdersDeltaCount = 0;
    this.lastOrdersSyncMode = 'none';
    this.ordersWatermarkIso = '';
    this.ordersServerCount = -1;
    this.ordersHasLegacyWithoutUpdatedAt = false;
    this.notifyOrderListeners();
  }

  /**
   * On-demand paginated & incremental invoice loader invoked ONLY inside the Pedidos tab.
   * - First load (or `fullResync: true`): cursor-paginated full history (no 500 cap!).
   * - Subsequent clicks: 1-RU server count check (detects cross-device deletions) +
   *   incremental delta query (`updatedAt >= watermark - 60s`), avoiding re-downloading
   *   hundreds/thousands of historical invoices!
   * - Built-in 3-second click cooldown + inflight mutex against rapid spam clicks.
   */
  async loadAdminOrders(
    options: boolean | { forceRefresh?: boolean; fullResync?: boolean } = true
  ): Promise<Order[]> {
    if (!authService.getCurrentUser() || !authService.getRawFirebaseUser()) {
      return this.cachedOrders;
    }

    const opts =
      typeof options === 'boolean'
        ? { forceRefresh: options, fullResync: false }
        : options;
    const fullResync = Boolean(opts.fullResync);

    // Anti-spam click cooldown (3s) — fullResync bypasses cooldown only if no inflight call
    const CLICK_COOLDOWN_MS = 3000;
    if (
      !fullResync &&
      this.hasLoadedOrdersInSession &&
      this.lastOrdersSyncAt > 0 &&
      Date.now() - this.lastOrdersSyncAt < CLICK_COOLDOWN_MS
    ) {
      return this.cachedOrders;
    }

    if (this.ordersSyncInflight) {
      return this.ordersSyncInflight;
    }

    this.ordersSyncInflight = (async () => {
      try {
        await this.flushPendingOrders();
        const sdk = await getFirestoreSdk();

        const canTryIncremental =
          !fullResync &&
          this.hasLoadedOrdersInSession &&
          Boolean(this.ordersWatermarkIso) &&
          !this.ordersHasLegacyWithoutUpdatedAt;

        if (canTryIncremental) {
          try {
            // 1. Lightweight 1-RU count aggregation to detect deletions made from other devices
            const countSnap = await sdk.getCountFromServer(sdk.collection(sdk.db, 'orders'));
            const liveServerCount = countSnap.data().count;

            if (this.ordersServerCount >= 0 && liveServerCount < this.ordersServerCount) {
              // At least one order was deleted elsewhere -> clean full resync to reconcile deletions
              return await this.runFullPaginatedOrdersLoad();
            }

            // 2. 60s overlap window handles concurrent edits & minor clock skew safely via ID dedup
            const watermarkMs = new Date(this.ordersWatermarkIso).getTime();
            const safeSinceIso = Number.isFinite(watermarkMs)
              ? new Date(Math.max(0, watermarkMs - 60_000)).toISOString()
              : this.ordersWatermarkIso;

            const deltaOrders: Order[] = [];
            let lastDocSnap:
              | import('firebase/firestore').QueryDocumentSnapshot<
                  import('firebase/firestore').DocumentData
                >
              | null = null;
            const PAGE_SIZE = 500;

            for (let page = 0; page < 20; page++) {
              const q: import('firebase/firestore').Query<
                import('firebase/firestore').DocumentData
              > = lastDocSnap
                ? sdk.query(
                    sdk.collection(sdk.db, 'orders'),
                    sdk.where('updatedAt', '>=', safeSinceIso),
                    sdk.orderBy('updatedAt', 'asc'),
                    sdk.startAfter(lastDocSnap),
                    sdk.limit(PAGE_SIZE)
                  )
                : sdk.query(
                    sdk.collection(sdk.db, 'orders'),
                    sdk.where('updatedAt', '>=', safeSinceIso),
                    sdk.orderBy('updatedAt', 'asc'),
                    sdk.limit(PAGE_SIZE)
                  );

              let snap: import('firebase/firestore').QuerySnapshot<
                import('firebase/firestore').DocumentData
              >;
              try {
                snap = await sdk.getDocsFromServer(q);
              } catch {
                snap = await sdk.getDocs(q);
              }

              if (snap.empty) break;
              snap.forEach((docSnap) => {
                const data = docSnap.data() as Order;
                deltaOrders.push({ ...data, id: data.id || docSnap.id });
              });
              if (snap.docs.length < PAGE_SIZE) break;
              lastDocSnap = snap.docs[snap.docs.length - 1];
            }

            // Merge delta by ID (new/updated server docs overwrite older local copies)
            const mergedById = new Map<string, Order>();
            for (const existing of this.cachedOrders) {
              mergedById.set(existing.id, existing);
            }
            for (const fresh of deltaOrders) {
              mergedById.set(fresh.id, fresh);
            }
            const pendingLocal = this.readPendingOrdersQueue();
            for (const pending of pendingLocal) {
              if (!mergedById.has(pending.id)) {
                mergedById.set(pending.id, pending);
              }
            }

            // Sanity check: if server has more orders than merged (e.g. a legacy order without updatedAt appeared),
            // reconcile via full paginated load so nothing is ever missed.
            const mergedServerApprox = mergedById.size - pendingLocal.filter((p) => !deltaOrders.some((d) => d.id === p.id)).length;
            if (liveServerCount > mergedServerApprox + pendingLocal.length) {
              return await this.runFullPaginatedOrdersLoad();
            }

            const mergedList = this.sortOrdersNewestFirst(Array.from(mergedById.values()));
            const wm = this.computeMaxOrderWatermark(mergedList);
            if (wm.watermarkIso && wm.watermarkIso > this.ordersWatermarkIso) {
              this.ordersWatermarkIso = wm.watermarkIso;
            }
            this.ordersServerCount = liveServerCount;
            this.cachedOrders = mergedList;
            this.hasLoadedOrdersInSession = true;
            this.lastOrdersSyncAt = Date.now();
            this.lastOrdersDeltaCount = deltaOrders.length;
            this.lastOrdersSyncMode = 'incremental';
            this.notifyOrderListeners();
            return mergedList;
          } catch {
            // If incremental query fails (e.g., index missing or offline), fall back cleanly to full paginated load
          }
        }

        return await this.runFullPaginatedOrdersLoad();
      } catch (err) {
        console.warn('Admin orders load notice:', err);
        this.hasLoadedOrdersInSession = true;
        this.notifyOrderListeners();
        return this.cachedOrders;
      } finally {
        this.ordersSyncInflight = null;
      }
    })();

    return this.ordersSyncInflight;
  }

  private async runFullPaginatedOrdersLoad(): Promise<Order[]> {
    const serverOrders = await this.fetchAllCollectionPaginated<Order>('orders', {
      pageSize: 500,
      serverFirst: true,
      maxPages: 25,
    });
    const pendingLocal = this.readPendingOrdersQueue();
    const serverIds = new Set(serverOrders.map((o) => o.id));
    const uniquePending = pendingLocal.filter((o) => !serverIds.has(o.id));
    const uniqueOrders = this.sortOrdersNewestFirst([...uniquePending, ...serverOrders]);

    const wm = this.computeMaxOrderWatermark(serverOrders);
    this.ordersWatermarkIso = wm.watermarkIso;
    this.ordersHasLegacyWithoutUpdatedAt = wm.hasLegacyWithoutUpdatedAt;
    this.ordersServerCount = serverOrders.length;
    this.cachedOrders = uniqueOrders;
    this.hasLoadedOrdersInSession = true;
    this.lastOrdersSyncAt = Date.now();
    this.lastOrdersDeltaCount = serverOrders.length;
    this.lastOrdersSyncMode = 'full';
    this.notifyOrderListeners();
    return uniqueOrders;
  }

  /**
   * Per-tab targeted refresh: clicking "Actualizar" ONLY queries the active tab's data.
   * ZERO invoice reads ever occur from Productos, Categorías, Marcas, or Configuración!
   */
  async syncAdminTab(
    tab: AdminTabKey,
    options?: { fullResync?: boolean }
  ): Promise<void> {
    if (!authService.getCurrentUser() || !authService.getRawFirebaseUser()) return;

    if (tab === 'pedidos') {
      await this.loadAdminOrders({
        forceRefresh: true,
        fullResync: Boolean(options?.fullResync),
      });
      return;
    }

    if (this.tabSyncInflight[tab]) {
      return this.tabSyncInflight[tab];
    }

    const promise = (async () => {
      try {
        if (tab === 'productos') {
          const [productsRes, inventoryRes] = await Promise.allSettled([
            this.fetchAllCollectionPaginated<Product>('products', { serverFirst: true }),
            this.fetchAllCollectionPaginated<ProductInventoryRecord>('product_inventory', {
              serverFirst: true,
            }),
          ]);
          if (productsRes.status === 'fulfilled') {
            this.applyProductsList(productsRes.value, { allowEmpty: true });
          }
          if (inventoryRes.status === 'fulfilled') {
            const nextMap: Record<string, ProductInventoryRecord> = {};
            for (const raw of inventoryRes.value) {
              const pid = raw.productId || (raw as { id?: string }).id;
              if (pid) nextMap[pid] = normalizeInventoryRecord(pid, raw);
            }
            this.cachedInventory = nextMap;
            this.notifyInventoryListeners();
          }
          this.markCatalogSyncedNow();
        } else if (tab === 'categorias') {
          const cats = await this.fetchAllCollectionPaginated<CategoryItem>('categories', {
            serverFirst: true,
          });
          this.applyCategoriesList(cats);
          this.markCatalogSyncedNow();
        } else if (tab === 'marcas') {
          const brands = await this.fetchAllCollectionPaginated<Brand>('brands', {
            serverFirst: true,
          });
          this.applyBrandsList(brands);
          this.markCatalogSyncedNow();
        } else if (tab === 'configuracion') {
          const settingsSnap = await this.getDocServerFirst('settings', 'store');
          if (settingsSnap.exists()) {
            this.applySettingsDoc(settingsSnap.data() as Partial<StoreSettings>);
          }
          this.markCatalogSyncedNow();
        }
        this.lastAdminSyncAt = Date.now();
      } finally {
        delete this.tabSyncInflight[tab];
      }
    })();

    this.tabSyncInflight[tab] = promise;
    return promise;
  }

  /**
   * Lazy on-demand admin entry synchronization (NO persistent listeners, ZERO `orders` reads!).
   * - Opening the Admin Panel loads ONLY private `product_inventory` (plus catalog if not already fresh)
   *   and NEVER reads `orders` — even when `forceRefresh = true`!
   */
  async syncAdminData(forceRefresh = false): Promise<void> {
    if (!authService.getCurrentUser() || !authService.getRawFirebaseUser()) return;

    const ADMIN_SESSION_TTL_MS = 30 * 60 * 1000;
    if (
      !forceRefresh &&
      this.lastAdminSyncAt > 0 &&
      Date.now() - this.lastAdminSyncAt < ADMIN_SESSION_TTL_MS
    ) {
      return;
    }

    if (this.adminSyncInflight) {
      return this.adminSyncInflight;
    }

    this.adminSyncInflight = (async () => {
      try {
        // Reuse already-fresh public catalog on panel open (saves ~145+ reads!) and load only private inventory.
        const needCatalog =
          forceRefresh ||
          this.cachedProducts.length === 0 ||
          !this.isLocalCatalogFresh(30 * 60 * 1000);

        const [
          productsRes,
          brandsRes,
          categoriesRes,
          settingsRes,
          inventoryRes,
        ] = await Promise.allSettled([
          needCatalog
            ? this.fetchAllCollectionPaginated<Product>('products', { serverFirst: forceRefresh })
            : Promise.resolve(null),
          needCatalog
            ? this.fetchAllCollectionPaginated<Brand>('brands', { serverFirst: forceRefresh })
            : Promise.resolve(null),
          needCatalog
            ? this.fetchAllCollectionPaginated<CategoryItem>('categories', {
                serverFirst: forceRefresh,
              })
            : Promise.resolve(null),
          needCatalog
            ? this.getDocServerFirst('settings', 'store')
            : Promise.resolve(null),
          this.fetchAllCollectionPaginated<ProductInventoryRecord>('product_inventory', {
            serverFirst: forceRefresh,
          }),
        ]);

        let anySuccess = false;

        if (productsRes.status === 'fulfilled' && productsRes.value) {
          this.applyProductsList(productsRes.value, { allowEmpty: true });
          anySuccess = true;
        }
        if (brandsRes.status === 'fulfilled' && brandsRes.value) {
          this.applyBrandsList(brandsRes.value);
          anySuccess = true;
        }
        if (categoriesRes.status === 'fulfilled' && categoriesRes.value) {
          this.applyCategoriesList(categoriesRes.value);
          anySuccess = true;
        }
        if (settingsRes.status === 'fulfilled' && settingsRes.value && settingsRes.value.exists()) {
          this.applySettingsDoc(settingsRes.value.data() as Partial<StoreSettings>);
          anySuccess = true;
        }
        if (inventoryRes.status === 'fulfilled') {
          const nextMap: Record<string, ProductInventoryRecord> = {};
          for (const raw of inventoryRes.value) {
            const pid = raw.productId || (raw as { id?: string }).id;
            if (pid) {
              nextMap[pid] = normalizeInventoryRecord(pid, raw);
            }
          }
          this.cachedInventory = nextMap;
          this.notifyInventoryListeners();
          anySuccess = true;
        }

        if (anySuccess) {
          this.lastAdminSyncAt = Date.now();
          if (needCatalog) {
            this.markCatalogSyncedNow();
          }
        }
      } finally {
        this.adminSyncInflight = null;
      }
    })();

    return this.adminSyncInflight;
  }

  private clearAdminPrivateData() {
    this.lastAdminSyncAt = 0;
    this.lastOrdersSyncAt = 0;
    this.lastOrdersDeltaCount = 0;
    this.lastOrdersSyncMode = 'none';
    this.ordersWatermarkIso = '';
    this.ordersServerCount = -1;
    this.ordersHasLegacyWithoutUpdatedAt = false;
    this.hasLoadedOrdersInSession = false;
    this.cachedInventory = {};
    this.cachedOrders = [];
    this.notifyInventoryListeners();
    this.notifyOrderListeners();
  }

  async seedCatalogToFirestore(): Promise<void> {
    try {
      const [{ db, doc, setDoc }, snap] = await Promise.all([
        getFirestoreSdk(),
        import('../data/catalogSnapshot'),
      ]);
      for (const prod of snap.INITIAL_PRODUCTS) {
        await setDoc(doc(db, 'products', prod.id), sanitizeForFirestore(prod));
      }
      this.cachedProducts = snap.INITIAL_PRODUCTS.map((p) => normalizeProductWithShades(p));
      this.saveProductsToLocalStorage();
      this.notifyProductListeners();
    } catch (err) {
      console.warn('Notice seeding initial catalog to Firestore:', err);
    }
  }

  async seedCatalogIfEmpty(): Promise<void> {
    try {
      const { db, collection, query, limit, getDocs } = await getFirestoreSdk();
      const snapshot = await getDocs(query(collection(db, 'products'), limit(1)));
      if (snapshot.empty) {
        await this.seedCatalogToFirestore();
      }
    } catch (e) {
      console.warn('Notice checking catalog seed:', e);
    }
  }

  private notifyProductListeners() {
    for (const listener of this.productListeners) {
      listener(this.cachedProducts);
    }
  }

  private notifyBrandListeners() {
    for (const listener of this.brandListeners) {
      listener(this.cachedBrands);
    }
  }

  private getEffectiveCategories(): CategoryItem[] {
    if (this.hasFirestoreCategories && this.cachedCategories.length > 0) {
      return [...this.cachedCategories].sort((a, b) => a.order - b.order);
    }
    return buildFallbackDefaultCategories(this.cachedProducts);
  }

  private notifyCategoryListeners() {
    const effective = this.getEffectiveCategories();
    for (const listener of this.categoryListeners) {
      listener(effective);
    }
  }

  private notifyInventoryListeners() {
    for (const listener of this.inventoryListeners) {
      listener(this.cachedInventory);
    }
  }

  private notifyOrderListeners() {
    for (const listener of this.orderListeners) {
      listener(this.cachedOrders);
    }
  }

  private notifySettingsListeners() {
    for (const listener of this.settingsListeners) {
      listener(this.cachedSettings);
    }
  }

  onProductsChange(callback: (products: Product[]) => void): () => void {
    this.productListeners.push(callback);
    callback(this.cachedProducts);
    return () => {
      this.productListeners = this.productListeners.filter((l) => l !== callback);
    };
  }

  onBrandsChange(callback: (brands: Brand[]) => void): () => void {
    this.brandListeners.push(callback);
    callback(this.cachedBrands);
    return () => {
      this.brandListeners = this.brandListeners.filter((l) => l !== callback);
    };
  }

  onCategoriesChange(callback: (categories: CategoryItem[]) => void): () => void {
    this.categoryListeners.push(callback);
    callback(this.getEffectiveCategories());
    return () => {
      this.categoryListeners = this.categoryListeners.filter((l) => l !== callback);
    };
  }

  onInventoryChange(
    callback: (inventory: Record<string, ProductInventoryRecord>) => void
  ): () => void {
    this.inventoryListeners.push(callback);
    callback(this.cachedInventory);
    return () => {
      this.inventoryListeners = this.inventoryListeners.filter((l) => l !== callback);
    };
  }

  onOrdersChange(callback: (orders: Order[]) => void): () => void {
    this.orderListeners.push(callback);
    callback(this.cachedOrders);
    return () => {
      this.orderListeners = this.orderListeners.filter((l) => l !== callback);
    };
  }

  onSettingsChange(callback: (settings: StoreSettings) => void): () => void {
    this.settingsListeners.push(callback);
    callback(this.cachedSettings);
    return () => {
      this.settingsListeners = this.settingsListeners.filter((l) => l !== callback);
    };
  }

  getProducts(): Product[] {
    return this.cachedProducts;
  }

  getProductById(id: string): Product | undefined {
    return this.cachedProducts.find((p) => p.id === id);
  }

  getBrands(): Brand[] {
    return this.cachedBrands;
  }

  getBrandById(id: string): Brand | undefined {
    return this.cachedBrands.find((b) => b.id === id);
  }

  getHasLoadedBrands(): boolean {
    return this.hasLoadedBrands;
  }

  getCategories(): CategoryItem[] {
    return this.getEffectiveCategories();
  }

  getInventoryMap(): Record<string, ProductInventoryRecord> {
    return this.cachedInventory;
  }

  getProductInventory(productId: string): ProductInventoryRecord {
    const existing = this.cachedInventory[productId];
    if (existing) return existing;
    return {
      productId,
      source: 'nuestro_stock',
      updatedAt: '',
    };
  }

  private ensureAdminAuthorized() {
    if (!authService.getCurrentUser() || !authService.getRawFirebaseUser()) {
      throw new Error(
        'Tu sesión administrativa de Firebase no está activa o expiró. Cierra sesión y vuelve a ingresar con tu correo y contraseña para guardar cambios.'
      );
    }
    this.markLocalAdminWriteNow();
  }

  private formatFirestoreAdminError(error: unknown, fallbackMessage: string): Error {
    const code = (error as { code?: string })?.code;
    const rawMessage = error instanceof Error ? error.message : String(error ?? '');
    const firebaseUser = authService.getRawFirebaseUser();
    console.error('[Dulzara Firestore Admin Write Error]', {
      code,
      message: rawMessage,
      hasFirebaseUser: Boolean(firebaseUser),
      emailVerified: firebaseUser?.emailVerified ?? false,
      userEmail: firebaseUser?.email ?? null,
    });

    if (code === 'permission-denied') {
      if (!firebaseUser) {
        return new Error(
          'Tu sesión de Firebase expiró o no está activa. Cierra sesión y vuelve a ingresar con tu correo y contraseña para guardar cambios.'
        );
      }
      if (!firebaseUser.emailVerified) {
        return new Error(
          'Tu correo aún no está verificado en Firebase. Cierra sesión, vuelve a ingresar y confirma el enlace de verificación enviado a tu correo.'
        );
      }
      return new Error(
        'Firebase rechazó el guardado por permisos o validación de datos. Verifica que tu sesión siga activa y que las imágenes no excedan el tamaño permitido.'
      );
    }
    if (
      code === 'invalid-argument' ||
      rawMessage.toLowerCase().includes('maximum size') ||
      rawMessage.toLowerCase().includes('1,048,576')
    ) {
      return new Error(
        'Los datos o la imagen superan el límite permitido por Firebase. Sube una imagen más liviana e inténtalo de nuevo.'
      );
    }
    if (error instanceof Error && error.message) {
      return error;
    }
    return new Error(fallbackMessage);
  }

  private buildUniqueBrandSlug(name: string, excludeBrandId?: string): string {
    const base = slugifyText(name) || 'marca';
    const existingSlugs = new Set(
      this.cachedBrands
        .filter((b) => b.id !== excludeBrandId)
        .map((b) => b.slug.toLowerCase())
    );
    if (!existingSlugs.has(base)) return base;
    let suffix = 2;
    while (existingSlugs.has(`${base}-${suffix}`)) {
      suffix += 1;
    }
    return `${base}-${suffix}`;
  }

  async addBrand(brandData: {
    name: string;
    logoUrl: string;
    description?: string;
  }): Promise<Brand> {
    this.ensureAdminAuthorized();

    const cleanName = brandData.name.trim();
    const cleanLogo = brandData.logoUrl.trim();
    const cleanDesc = brandData.description?.trim() || '';

    if (!cleanName) {
      throw new Error('El nombre de la marca es obligatorio.');
    }
    if (!cleanLogo) {
      throw new Error('Debes cargar el logotipo de la marca.');
    }
    if (cleanLogo.length > 290000) {
      throw new Error('El logotipo es demasiado pesado. Por favor sube una imagen más liviana.');
    }

    const id = `brand-${Date.now().toString(36)}-${Math.random().toString(36).substring(2, 6)}`;
    const slug = this.buildUniqueBrandSlug(cleanName);
    const now = new Date().toISOString();

    const newBrand: Brand = sanitizeForFirestore({
      id,
      name: cleanName,
      slug,
      logoUrl: cleanLogo,
      ...(cleanDesc ? { description: cleanDesc } : {}),
      createdAt: now,
      updatedAt: now,
    });

    try {
      const { db, doc, setDoc } = await getFirestoreSdk();
      await setDoc(doc(db, 'brands', id), newBrand);
    } catch (error) {
      throw this.formatFirestoreAdminError(error, 'No se pudo guardar la marca en la base de datos.');
    }

    this.cachedBrands = [...this.cachedBrands.filter((b) => b.id !== id), newBrand].sort((a, b) =>
      a.name.localeCompare(b.name, 'es', { sensitivity: 'base' })
    );
    this.hasLoadedBrands = true;
    this.saveBrandsToLocalStorage();
    this.notifyBrandListeners();
    this.scheduleCatalogRevalidation();

    return newBrand;
  }

  async updateBrand(
    id: string,
    updates: { name?: string; logoUrl?: string; description?: string }
  ): Promise<Brand> {
    this.ensureAdminAuthorized();

    const current = this.getBrandById(id);
    if (!current) {
      throw new Error('La marca seleccionada no existe.');
    }

    const nextName = updates.name !== undefined ? updates.name.trim() : current.name;
    const nextLogo = updates.logoUrl !== undefined ? updates.logoUrl.trim() : current.logoUrl;
    const nextDesc =
      updates.description !== undefined
        ? updates.description.trim()
        : current.description || '';

    if (!nextName) {
      throw new Error('El nombre de la marca no puede quedar vacío.');
    }
    if (!nextLogo) {
      throw new Error('El logotipo de la marca es obligatorio.');
    }
    if (nextLogo.length > 290000) {
      throw new Error('El logotipo es demasiado pesado. Por favor sube una imagen más liviana.');
    }

    const nextSlug =
      nextName.toLowerCase() !== current.name.toLowerCase()
        ? this.buildUniqueBrandSlug(nextName, id)
        : current.slug || this.buildUniqueBrandSlug(nextName, id);

    const updatedBrand: Brand = sanitizeForFirestore({
      id: current.id,
      name: nextName,
      slug: nextSlug,
      logoUrl: nextLogo,
      ...(nextDesc ? { description: nextDesc } : {}),
      createdAt: current.createdAt,
      updatedAt: new Date().toISOString(),
    });

    try {
      const { db, doc, setDoc } = await getFirestoreSdk();
      await setDoc(doc(db, 'brands', id), updatedBrand);
    } catch (error) {
      throw this.formatFirestoreAdminError(error, 'No se pudo actualizar la marca en la base de datos.');
    }

    this.cachedBrands = this.cachedBrands
      .map((b) => (b.id === id ? updatedBrand : b))
      .sort((a, b) => a.name.localeCompare(b.name, 'es', { sensitivity: 'base' }));
    this.saveBrandsToLocalStorage();
    this.notifyBrandListeners();
    this.scheduleCatalogRevalidation();

    return updatedBrand;
  }

  /**
   * Deletes a brand and safely unlinks all associated products without deleting any product
   * from the general catalog.
   */
  async deleteBrand(id: string): Promise<{ unlinkedCount: number }> {
    this.ensureAdminAuthorized();

    const now = new Date().toISOString();
    const linkedProducts = this.cachedProducts.filter((p) => p.brandId === id);

    try {
      const { db, doc, writeBatch, deleteDoc, deleteField } = await getFirestoreSdk();
      const CHUNK_SIZE = 400;
      for (let i = 0; i < linkedProducts.length; i += CHUNK_SIZE) {
        const chunk = linkedProducts.slice(i, i + CHUNK_SIZE);
        const batch = writeBatch(db);
        for (const prod of chunk) {
          batch.update(doc(db, 'products', prod.id), {
            isRecognizedBrand: false,
            brandId: deleteField(),
            updatedAt: now,
          });
        }
        await batch.commit();
      }
      await deleteDoc(doc(db, 'brands', id));
    } catch (error) {
      throw this.formatFirestoreAdminError(error, 'No se pudo eliminar la marca en la base de datos.');
    }

    if (linkedProducts.length > 0) {
      const linkedSet = new Set(linkedProducts.map((p) => p.id));
      this.cachedProducts = this.cachedProducts.map((p) => {
        if (!linkedSet.has(p.id)) return p;
        const copy: Product = {
          ...p,
          isRecognizedBrand: false,
          updatedAt: now,
        };
        delete copy.brandId;
        return copy;
      });
      this.saveProductsToLocalStorage();
      this.notifyProductListeners();
    }

    this.cachedBrands = this.cachedBrands.filter((b) => b.id !== id);
    this.saveBrandsToLocalStorage();
    this.notifyBrandListeners();
    this.scheduleCatalogRevalidation();

    return { unlinkedCount: linkedProducts.length };
  }

  /**
   * Associates multiple catalog products with a brand using the same product record
   * (no duplication of prices, inventory, or catalog entries).
   */
  async assignProductsToBrand(brandId: string, productIds: string[]): Promise<number> {
    this.ensureAdminAuthorized();

    const brand = this.getBrandById(brandId);
    if (!brand) {
      throw new Error('La marca seleccionada no existe.');
    }

    const uniqueIds = Array.from(new Set(productIds)).filter((pid) =>
      this.cachedProducts.some((p) => p.id === pid)
    );
    if (uniqueIds.length === 0) return 0;

    const now = new Date().toISOString();

    try {
      const { db, doc, writeBatch } = await getFirestoreSdk();
      const CHUNK_SIZE = 400;
      for (let i = 0; i < uniqueIds.length; i += CHUNK_SIZE) {
        const chunk = uniqueIds.slice(i, i + CHUNK_SIZE);
        const batch = writeBatch(db);
        for (const pid of chunk) {
          batch.set(
            doc(db, 'products', pid),
            {
              isRecognizedBrand: true,
              brandId,
              updatedAt: now,
            },
            { merge: true }
          );
        }
        await batch.commit();
      }
    } catch (error) {
      throw this.formatFirestoreAdminError(error, 'No se pudieron asociar los productos a la marca.');
    }

    const idSet = new Set(uniqueIds);
    this.cachedProducts = this.cachedProducts.map((p) =>
      idSet.has(p.id)
        ? {
            ...p,
            isRecognizedBrand: true,
            brandId,
            updatedAt: now,
          }
        : p
    );
    this.saveProductsToLocalStorage();
    this.notifyProductListeners();
    this.scheduleCatalogRevalidation();

    return uniqueIds.length;
  }

  /**
   * Unlinks multiple products from a brand without deleting them from the general catalog.
   */
  async unlinkProductsFromBrand(productIds: string[], brandId?: string): Promise<number> {
    this.ensureAdminAuthorized();

    const uniqueIds = Array.from(new Set(productIds)).filter((pid) => {
      const prod = this.cachedProducts.find((p) => p.id === pid);
      if (!prod) return false;
      if (brandId && prod.brandId !== brandId) return false;
      return true;
    });
    if (uniqueIds.length === 0) return 0;

    const now = new Date().toISOString();

    try {
      const { db, doc, writeBatch, deleteField } = await getFirestoreSdk();
      const CHUNK_SIZE = 400;
      for (let i = 0; i < uniqueIds.length; i += CHUNK_SIZE) {
        const chunk = uniqueIds.slice(i, i + CHUNK_SIZE);
        const batch = writeBatch(db);
        for (const pid of chunk) {
          batch.update(doc(db, 'products', pid), {
            isRecognizedBrand: false,
            brandId: deleteField(),
            updatedAt: now,
          });
        }
        await batch.commit();
      }
    } catch (error) {
      throw this.formatFirestoreAdminError(error, 'No se pudieron desvincular los productos de la marca.');
    }

    const idSet = new Set(uniqueIds);
    this.cachedProducts = this.cachedProducts.map((p) => {
      if (!idSet.has(p.id)) return p;
      const copy: Product = {
        ...p,
        isRecognizedBrand: false,
        updatedAt: now,
      };
      delete copy.brandId;
      return copy;
    });
    this.saveProductsToLocalStorage();
    this.notifyProductListeners();
    this.scheduleCatalogRevalidation();

    return uniqueIds.length;
  }

  // =========================================================================
  // DYNAMIC CATEGORIES & SUBCATEGORIES MANAGEMENT
  // =========================================================================

  private buildUniqueCategorySlug(name: string, excludeCategoryId?: string): string {
    const base = slugifyText(name) || 'categoria';
    const existingSlugs = new Set(
      this.getEffectiveCategories()
        .filter((c) => c.id !== excludeCategoryId)
        .map((c) => c.slug.toLowerCase())
    );
    if (!existingSlugs.has(base)) return base;
    let suffix = 2;
    while (existingSlugs.has(`${base}-${suffix}`)) {
      suffix += 1;
    }
    return `${base}-${suffix}`;
  }

  private buildUniqueSubcategorySlug(
    category: CategoryItem,
    name: string,
    excludeSubId?: string
  ): string {
    const base = slugifyText(name) || 'subcategoria';
    const existingSlugs = new Set(
      (category.subcategories || [])
        .filter((s) => s.id !== excludeSubId)
        .map((s) => s.slug.toLowerCase())
    );
    if (!existingSlugs.has(base)) return base;
    let suffix = 2;
    while (existingSlugs.has(`${base}-${suffix}`)) {
      suffix += 1;
    }
    return `${base}-${suffix}`;
  }

  /**
   * Ensures existing fallback categories are materialized into Firestore /categories
   * before the first admin category mutation so current categories are preserved intact.
   */
  private async ensureCategoriesPersisted(): Promise<CategoryItem[]> {
    if (this.hasFirestoreCategories && this.cachedCategories.length > 0) {
      return [...this.cachedCategories].sort((a, b) => a.order - b.order);
    }

    const defaults = buildFallbackDefaultCategories(this.cachedProducts);
    if (defaults.length === 0) return [];

    try {
      const { db, doc, writeBatch } = await getFirestoreSdk();
      const batch = writeBatch(db);
      for (const cat of defaults) {
        batch.set(doc(db, 'categories', cat.id), sanitizeForFirestore(cat));
      }
      await batch.commit();
    } catch (error) {
      throw this.formatFirestoreAdminError(
        error,
        'No se pudieron inicializar las categorías en la base de datos.'
      );
    }

    this.cachedCategories = defaults;
    this.hasFirestoreCategories = true;
    this.saveCategoriesToLocalStorage();
    return [...defaults];
  }

  async addCategory(data: {
    name: string;
    description?: string;
    imageUrl?: string;
  }): Promise<CategoryItem> {
    this.ensureAdminAuthorized();

    const cleanName = data.name.trim();
    const cleanDesc = data.description?.trim() || '';
    const cleanImg = data.imageUrl?.trim() || '';

    if (!cleanName) {
      throw new Error('El nombre de la categoría es obligatorio.');
    }
    if (cleanImg.length > 290000) {
      throw new Error('La imagen de la categoría es demasiado pesada. Sube una imagen más liviana.');
    }

    const existing = await this.ensureCategoriesPersisted();
    const duplicate = existing.find(
      (c) => c.name.trim().toLowerCase() === cleanName.toLowerCase()
    );
    if (duplicate) {
      throw new Error(`Ya existe una categoría llamada "${duplicate.name}".`);
    }

    const id = `cat-${Date.now().toString(36)}-${Math.random().toString(36).substring(2, 6)}`;
    const slug = this.buildUniqueCategorySlug(cleanName);
    const maxOrder = existing.reduce((max, c) => Math.max(max, c.order), -1);
    const now = new Date().toISOString();

    const newCategory: CategoryItem = sanitizeForFirestore({
      id,
      name: cleanName,
      slug,
      order: maxOrder + 1,
      ...(cleanDesc ? { description: cleanDesc } : {}),
      ...(cleanImg ? { imageUrl: cleanImg } : {}),
      subcategories: [],
      createdAt: now,
      updatedAt: now,
    });

    try {
      const { db, doc, setDoc } = await getFirestoreSdk();
      await setDoc(doc(db, 'categories', id), newCategory);
    } catch (error) {
      throw this.formatFirestoreAdminError(
        error,
        'No se pudo crear la categoría en la base de datos.'
      );
    }

    const baseCategories =
      this.cachedCategories.length >= existing.length ? this.cachedCategories : existing;
    this.cachedCategories = this.dedupeById([
      ...baseCategories.filter((c) => c.id !== id),
      newCategory,
    ]).sort((a, b) => a.order - b.order);
    this.hasFirestoreCategories = true;
    this.saveCategoriesToLocalStorage();
    this.notifyCategoryListeners();
    this.scheduleCatalogRevalidation();

    return newCategory;
  }

  async updateCategory(
    id: string,
    updates: { name?: string; description?: string; imageUrl?: string }
  ): Promise<CategoryItem> {
    this.ensureAdminAuthorized();
    const existing = await this.ensureCategoriesPersisted();
    const current = existing.find((c) => c.id === id);
    if (!current) {
      throw new Error('La categoría seleccionada no existe.');
    }

    const nextName = updates.name !== undefined ? updates.name.trim() : current.name;
    const nextDesc =
      updates.description !== undefined
        ? updates.description.trim()
        : current.description || '';
    const nextImg =
      updates.imageUrl !== undefined ? updates.imageUrl.trim() : current.imageUrl || '';

    if (!nextName) {
      throw new Error('El nombre de la categoría no puede quedar vacío.');
    }
    if (nextImg.length > 290000) {
      throw new Error('La imagen de la categoría es demasiado pesada. Sube una imagen más liviana.');
    }

    const duplicate = existing.find(
      (c) => c.id !== id && c.name.trim().toLowerCase() === nextName.toLowerCase()
    );
    if (duplicate) {
      throw new Error(`Ya existe otra categoría llamada "${duplicate.name}".`);
    }

    const nameChanged = nextName !== current.name;
    const nextSlug =
      nextName.toLowerCase() !== current.name.toLowerCase()
        ? this.buildUniqueCategorySlug(nextName, id)
        : current.slug;
    const now = new Date().toISOString();

    const updatedCategory: CategoryItem = sanitizeForFirestore({
      id: current.id,
      name: nextName,
      slug: nextSlug,
      order: current.order,
      ...(nextDesc ? { description: nextDesc } : {}),
      ...(nextImg ? { imageUrl: nextImg } : {}),
      subcategories: current.subcategories || [],
      createdAt: current.createdAt || now,
      updatedAt: now,
    });

    const affectedProducts = nameChanged
      ? this.cachedProducts.filter(
          (p) =>
            p.categoryId === id ||
            p.category.trim().toLowerCase() === current.name.trim().toLowerCase()
        )
      : [];

    try {
      const { db, doc, setDoc, writeBatch } = await getFirestoreSdk();
      await setDoc(doc(db, 'categories', id), updatedCategory);
      if (affectedProducts.length > 0) {
        const CHUNK_SIZE = 400;
        for (let i = 0; i < affectedProducts.length; i += CHUNK_SIZE) {
          const chunk = affectedProducts.slice(i, i + CHUNK_SIZE);
          const batch = writeBatch(db);
          for (const prod of chunk) {
            batch.set(
              doc(db, 'products', prod.id),
              {
                category: nextName,
                categoryId: id,
                updatedAt: now,
              },
              { merge: true }
            );
          }
          await batch.commit();
        }
      }
    } catch (error) {
      throw this.formatFirestoreAdminError(
        error,
        'No se pudo actualizar la categoría en la base de datos.'
      );
    }

    if (affectedProducts.length > 0) {
      const affectedSet = new Set(affectedProducts.map((p) => p.id));
      this.cachedProducts = this.cachedProducts.map((p) =>
        affectedSet.has(p.id)
          ? { ...p, category: nextName, categoryId: id, updatedAt: now }
          : p
      );
      this.saveProductsToLocalStorage();
      this.notifyProductListeners();
    }

    this.cachedCategories = existing
      .map((c) => (c.id === id ? updatedCategory : c))
      .sort((a, b) => a.order - b.order);
    this.saveCategoriesToLocalStorage();
    this.notifyCategoryListeners();
    this.scheduleCatalogRevalidation();

    return updatedCategory;
  }

  /**
   * Deletes a category WITHOUT deleting any products from the catalog.
   * Products in this category are cleanly detached from the deleted category & subcategories.
   */
  async deleteCategory(id: string): Promise<{ unlinkedCount: number }> {
    this.ensureAdminAuthorized();
    const existing = await this.ensureCategoriesPersisted();
    const current = existing.find((c) => c.id === id);
    if (!current) {
      throw new Error('La categoría seleccionada no existe.');
    }

    const now = new Date().toISOString();
    const linkedProducts = this.cachedProducts.filter(
      (p) =>
        p.categoryId === id ||
        p.category.trim().toLowerCase() === current.name.trim().toLowerCase()
    );

    try {
      const { db, doc, writeBatch, deleteDoc, deleteField } = await getFirestoreSdk();
      const CHUNK_SIZE = 400;
      for (let i = 0; i < linkedProducts.length; i += CHUNK_SIZE) {
        const chunk = linkedProducts.slice(i, i + CHUNK_SIZE);
        const batch = writeBatch(db);
        for (const prod of chunk) {
          batch.update(doc(db, 'products', prod.id), {
            category: 'General',
            categoryId: deleteField(),
            subcategory: deleteField(),
            subcategoryId: deleteField(),
            updatedAt: now,
          });
        }
        await batch.commit();
      }
      await deleteDoc(doc(db, 'categories', id));
    } catch (error) {
      throw this.formatFirestoreAdminError(
        error,
        'No se pudo eliminar la categoría en la base de datos.'
      );
    }

    if (linkedProducts.length > 0) {
      const linkedSet = new Set(linkedProducts.map((p) => p.id));
      this.cachedProducts = this.cachedProducts.map((p) => {
        if (!linkedSet.has(p.id)) return p;
        const copy: Product = {
          ...p,
          category: 'General',
          updatedAt: now,
        };
        delete copy.categoryId;
        delete copy.subcategory;
        delete copy.subcategoryId;
        return copy;
      });
      this.saveProductsToLocalStorage();
      this.notifyProductListeners();
    }

    this.cachedCategories = existing
      .filter((c) => c.id !== id)
      .map((c, idx) => ({ ...c, order: idx }));
    this.hasFirestoreCategories = this.cachedCategories.length > 0;
    this.saveCategoriesToLocalStorage();
    this.notifyCategoryListeners();
    this.scheduleCatalogRevalidation();

    return { unlinkedCount: linkedProducts.length };
  }

  async reorderCategories(orderedIds: string[]): Promise<void> {
    this.ensureAdminAuthorized();
    const existing = await this.ensureCategoriesPersisted();
    const mapById = new Map(existing.map((c) => [c.id, c]));
    const reordered: CategoryItem[] = [];
    const seen = new Set<string>();
    const now = new Date().toISOString();

    for (const id of orderedIds) {
      const cat = mapById.get(id);
      if (cat && !seen.has(id)) {
        seen.add(id);
        reordered.push({ ...cat, order: reordered.length, updatedAt: now });
      }
    }
    for (const cat of existing) {
      if (!seen.has(cat.id)) {
        reordered.push({ ...cat, order: reordered.length, updatedAt: now });
      }
    }

    try {
      const { db, doc, writeBatch } = await getFirestoreSdk();
      const batch = writeBatch(db);
      for (const cat of reordered) {
        batch.set(doc(db, 'categories', cat.id), sanitizeForFirestore(cat));
      }
      await batch.commit();
    } catch (error) {
      throw this.formatFirestoreAdminError(
        error,
        'No se pudo guardar el nuevo orden de las categorías.'
      );
    }

    this.cachedCategories = reordered;
    this.saveCategoriesToLocalStorage();
    this.notifyCategoryListeners();
    this.scheduleCatalogRevalidation();
  }

  async addSubcategory(
    categoryId: string,
    data: { name: string; imageUrl?: string }
  ): Promise<CategoryItem> {
    this.ensureAdminAuthorized();
    const cleanName = data.name.trim();
    const cleanImg = data.imageUrl?.trim() || '';

    if (!cleanName) {
      throw new Error('El nombre de la subcategoría es obligatorio.');
    }
    if (cleanImg.length > 290000) {
      throw new Error('La imagen de la subcategoría es demasiado pesada.');
    }

    const existing = await this.ensureCategoriesPersisted();
    const parent = existing.find((c) => c.id === categoryId);
    if (!parent) {
      throw new Error('La categoría principal no existe.');
    }

    const currentSubs = parent.subcategories || [];
    const duplicate = currentSubs.find(
      (s) => s.name.trim().toLowerCase() === cleanName.toLowerCase()
    );
    if (duplicate) {
      throw new Error(`Ya existe la subcategoría "${duplicate.name}" en ${parent.name}.`);
    }

    const subId = `sub-${Date.now().toString(36)}-${Math.random().toString(36).substring(2, 6)}`;
    const slug = this.buildUniqueSubcategorySlug(parent, cleanName);
    const maxOrder = currentSubs.reduce((max, s) => Math.max(max, s.order), -1);

    const newSub: SubcategoryItem = sanitizeForFirestore({
      id: subId,
      name: cleanName,
      slug,
      order: maxOrder + 1,
      ...(cleanImg ? { imageUrl: cleanImg } : {}),
    });

    const updatedParent: CategoryItem = sanitizeForFirestore({
      ...parent,
      subcategories: [...currentSubs, newSub].sort((a, b) => a.order - b.order),
      updatedAt: new Date().toISOString(),
    });

    try {
      const { db, doc, setDoc } = await getFirestoreSdk();
      await setDoc(doc(db, 'categories', categoryId), updatedParent);
    } catch (error) {
      throw this.formatFirestoreAdminError(
        error,
        'No se pudo agregar la subcategoría en la base de datos.'
      );
    }

    this.cachedCategories = existing
      .map((c) => (c.id === categoryId ? updatedParent : c))
      .sort((a, b) => a.order - b.order);
    this.saveCategoriesToLocalStorage();
    this.notifyCategoryListeners();
    this.scheduleCatalogRevalidation();

    return updatedParent;
  }

  async updateSubcategory(
    categoryId: string,
    subId: string,
    updates: { name?: string; imageUrl?: string }
  ): Promise<CategoryItem> {
    this.ensureAdminAuthorized();
    const existing = await this.ensureCategoriesPersisted();
    const parent = existing.find((c) => c.id === categoryId);
    if (!parent) {
      throw new Error('La categoría principal no existe.');
    }
    const currentSub = (parent.subcategories || []).find((s) => s.id === subId);
    if (!currentSub) {
      throw new Error('La subcategoría seleccionada no existe.');
    }

    const nextName = updates.name !== undefined ? updates.name.trim() : currentSub.name;
    const nextImg =
      updates.imageUrl !== undefined ? updates.imageUrl.trim() : currentSub.imageUrl || '';

    if (!nextName) {
      throw new Error('El nombre de la subcategoría no puede quedar vacío.');
    }
    if (nextImg.length > 290000) {
      throw new Error('La imagen de la subcategoría es demasiado pesada.');
    }

    const duplicate = (parent.subcategories || []).find(
      (s) => s.id !== subId && s.name.trim().toLowerCase() === nextName.toLowerCase()
    );
    if (duplicate) {
      throw new Error(`Ya existe otra subcategoría llamada "${duplicate.name}".`);
    }

    const nameChanged = nextName !== currentSub.name;
    const nextSlug =
      nextName.toLowerCase() !== currentSub.name.toLowerCase()
        ? this.buildUniqueSubcategorySlug(parent, nextName, subId)
        : currentSub.slug;
    const now = new Date().toISOString();

    const updatedSub: SubcategoryItem = sanitizeForFirestore({
      id: currentSub.id,
      name: nextName,
      slug: nextSlug,
      order: currentSub.order,
      ...(nextImg ? { imageUrl: nextImg } : {}),
    });

    const updatedParent: CategoryItem = sanitizeForFirestore({
      ...parent,
      subcategories: (parent.subcategories || []).map((s) =>
        s.id === subId ? updatedSub : s
      ),
      updatedAt: now,
    });

    const affectedProducts = nameChanged
      ? this.cachedProducts.filter(
          (p) =>
            p.subcategoryId === subId ||
            ((p.categoryId === categoryId ||
              p.category.trim().toLowerCase() === parent.name.trim().toLowerCase()) &&
              (p.subcategory || '').trim().toLowerCase() ===
                currentSub.name.trim().toLowerCase())
        )
      : [];

    try {
      const { db, doc, setDoc, writeBatch } = await getFirestoreSdk();
      await setDoc(doc(db, 'categories', categoryId), updatedParent);
      if (affectedProducts.length > 0) {
        const CHUNK_SIZE = 400;
        for (let i = 0; i < affectedProducts.length; i += CHUNK_SIZE) {
          const chunk = affectedProducts.slice(i, i + CHUNK_SIZE);
          const batch = writeBatch(db);
          for (const prod of chunk) {
            batch.set(
              doc(db, 'products', prod.id),
              {
                subcategory: nextName,
                subcategoryId: subId,
                updatedAt: now,
              },
              { merge: true }
            );
          }
          await batch.commit();
        }
      }
    } catch (error) {
      throw this.formatFirestoreAdminError(
        error,
        'No se pudo actualizar la subcategoría en la base de datos.'
      );
    }

    if (affectedProducts.length > 0) {
      const affectedSet = new Set(affectedProducts.map((p) => p.id));
      this.cachedProducts = this.cachedProducts.map((p) =>
        affectedSet.has(p.id)
          ? { ...p, subcategory: nextName, subcategoryId: subId, updatedAt: now }
          : p
      );
      this.saveProductsToLocalStorage();
      this.notifyProductListeners();
    }

    this.cachedCategories = existing
      .map((c) => (c.id === categoryId ? updatedParent : c))
      .sort((a, b) => a.order - b.order);
    this.saveCategoriesToLocalStorage();
    this.notifyCategoryListeners();
    this.scheduleCatalogRevalidation();

    return updatedParent;
  }

  /**
   * Deletes a subcategory WITHOUT deleting any products from the catalog or parent category.
   */
  async deleteSubcategory(
    categoryId: string,
    subId: string
  ): Promise<{ unlinkedCount: number }> {
    this.ensureAdminAuthorized();
    const existing = await this.ensureCategoriesPersisted();
    const parent = existing.find((c) => c.id === categoryId);
    if (!parent) {
      throw new Error('La categoría principal no existe.');
    }
    const targetSub = (parent.subcategories || []).find((s) => s.id === subId);
    if (!targetSub) {
      throw new Error('La subcategoría seleccionada no existe.');
    }

    const now = new Date().toISOString();
    const linkedProducts = this.cachedProducts.filter(
      (p) =>
        p.subcategoryId === subId ||
        ((p.categoryId === categoryId ||
          p.category.trim().toLowerCase() === parent.name.trim().toLowerCase()) &&
          (p.subcategory || '').trim().toLowerCase() === targetSub.name.trim().toLowerCase())
    );

    const updatedParent: CategoryItem = sanitizeForFirestore({
      ...parent,
      subcategories: (parent.subcategories || [])
        .filter((s) => s.id !== subId)
        .map((s, idx) => ({ ...s, order: idx })),
      updatedAt: now,
    });

    try {
      const { db, doc, setDoc, writeBatch, deleteField } = await getFirestoreSdk();
      const CHUNK_SIZE = 400;
      for (let i = 0; i < linkedProducts.length; i += CHUNK_SIZE) {
        const chunk = linkedProducts.slice(i, i + CHUNK_SIZE);
        const batch = writeBatch(db);
        for (const prod of chunk) {
          batch.update(doc(db, 'products', prod.id), {
            subcategory: deleteField(),
            subcategoryId: deleteField(),
            updatedAt: now,
          });
        }
        await batch.commit();
      }
      await setDoc(doc(db, 'categories', categoryId), updatedParent);
    } catch (error) {
      throw this.formatFirestoreAdminError(
        error,
        'No se pudo eliminar la subcategoría en la base de datos.'
      );
    }

    if (linkedProducts.length > 0) {
      const linkedSet = new Set(linkedProducts.map((p) => p.id));
      this.cachedProducts = this.cachedProducts.map((p) => {
        if (!linkedSet.has(p.id)) return p;
        const copy: Product = { ...p, updatedAt: now };
        delete copy.subcategory;
        delete copy.subcategoryId;
        return copy;
      });
      this.saveProductsToLocalStorage();
      this.notifyProductListeners();
    }

    this.cachedCategories = existing
      .map((c) => (c.id === categoryId ? updatedParent : c))
      .sort((a, b) => a.order - b.order);
    this.saveCategoriesToLocalStorage();
    this.notifyCategoryListeners();
    this.scheduleCatalogRevalidation();

    return { unlinkedCount: linkedProducts.length };
  }

  async reorderSubcategories(
    categoryId: string,
    orderedSubIds: string[]
  ): Promise<CategoryItem> {
    this.ensureAdminAuthorized();
    const existing = await this.ensureCategoriesPersisted();
    const parent = existing.find((c) => c.id === categoryId);
    if (!parent) {
      throw new Error('La categoría principal no existe.');
    }

    const subs = parent.subcategories || [];
    const mapById = new Map(subs.map((s) => [s.id, s]));
    const reordered: SubcategoryItem[] = [];
    const seen = new Set<string>();

    for (const id of orderedSubIds) {
      const sub = mapById.get(id);
      if (sub && !seen.has(id)) {
        seen.add(id);
        reordered.push({ ...sub, order: reordered.length });
      }
    }
    for (const sub of subs) {
      if (!seen.has(sub.id)) {
        reordered.push({ ...sub, order: reordered.length });
      }
    }

    const updatedParent: CategoryItem = sanitizeForFirestore({
      ...parent,
      subcategories: reordered,
      updatedAt: new Date().toISOString(),
    });

    try {
      const { db, doc, setDoc } = await getFirestoreSdk();
      await setDoc(doc(db, 'categories', categoryId), updatedParent);
    } catch (error) {
      throw this.formatFirestoreAdminError(
        error,
        'No se pudo guardar el nuevo orden de las subcategorías.'
      );
    }

    this.cachedCategories = existing
      .map((c) => (c.id === categoryId ? updatedParent : c))
      .sort((a, b) => a.order - b.order);
    this.saveCategoriesToLocalStorage();
    this.notifyCategoryListeners();
    this.scheduleCatalogRevalidation();

    return updatedParent;
  }

  /**
   * Associates multiple products with a category (and optionally a subcategory)
   * using the same catalog record — no product duplication.
   */
  async assignProductsToCategory(
    productIds: string[],
    categoryId: string,
    subcategoryId?: string
  ): Promise<number> {
    this.ensureAdminAuthorized();
    const existing = await this.ensureCategoriesPersisted();
    const targetCategory = existing.find((c) => c.id === categoryId);
    if (!targetCategory) {
      throw new Error('La categoría seleccionada no existe.');
    }

    const targetSub = subcategoryId
      ? (targetCategory.subcategories || []).find((s) => s.id === subcategoryId)
      : undefined;

    const uniqueIds = Array.from(new Set(productIds)).filter((pid) =>
      this.cachedProducts.some((p) => p.id === pid)
    );
    if (uniqueIds.length === 0) return 0;

    const now = new Date().toISOString();

    try {
      const { db, doc, writeBatch, deleteField } = await getFirestoreSdk();
      const CHUNK_SIZE = 400;
      for (let i = 0; i < uniqueIds.length; i += CHUNK_SIZE) {
        const chunk = uniqueIds.slice(i, i + CHUNK_SIZE);
        const batch = writeBatch(db);
        for (const pid of chunk) {
          if (targetSub) {
            batch.set(
              doc(db, 'products', pid),
              {
                category: targetCategory.name,
                categoryId: targetCategory.id,
                subcategory: targetSub.name,
                subcategoryId: targetSub.id,
                updatedAt: now,
              },
              { merge: true }
            );
          } else {
            batch.update(doc(db, 'products', pid), {
              category: targetCategory.name,
              categoryId: targetCategory.id,
              subcategory: deleteField(),
              subcategoryId: deleteField(),
              updatedAt: now,
            });
          }
        }
        await batch.commit();
      }
    } catch (error) {
      throw this.formatFirestoreAdminError(
        error,
        'No se pudieron asociar los productos a la categoría seleccionada.'
      );
    }

    const idSet = new Set(uniqueIds);
    this.cachedProducts = this.cachedProducts.map((p) => {
      if (!idSet.has(p.id)) return p;
      const updated: Product = {
        ...p,
        category: targetCategory.name,
        categoryId: targetCategory.id,
        updatedAt: now,
      };
      if (targetSub) {
        updated.subcategory = targetSub.name;
        updated.subcategoryId = targetSub.id;
      } else {
        delete updated.subcategory;
        delete updated.subcategoryId;
      }
      return updated;
    });
    this.saveProductsToLocalStorage();
    this.notifyProductListeners();
    this.scheduleCatalogRevalidation();

    return uniqueIds.length;
  }

  async unlinkProductsFromSubcategory(productIds: string[]): Promise<number> {
    this.ensureAdminAuthorized();
    const uniqueIds = Array.from(new Set(productIds)).filter((pid) =>
      this.cachedProducts.some((p) => p.id === pid)
    );
    if (uniqueIds.length === 0) return 0;

    const now = new Date().toISOString();

    try {
      const { db, doc, writeBatch, deleteField } = await getFirestoreSdk();
      const CHUNK_SIZE = 400;
      for (let i = 0; i < uniqueIds.length; i += CHUNK_SIZE) {
        const chunk = uniqueIds.slice(i, i + CHUNK_SIZE);
        const batch = writeBatch(db);
        for (const pid of chunk) {
          batch.update(doc(db, 'products', pid), {
            subcategory: deleteField(),
            subcategoryId: deleteField(),
            updatedAt: now,
          });
        }
        await batch.commit();
      }
    } catch (error) {
      throw this.formatFirestoreAdminError(
        error,
        'No se pudieron desvincular los productos de la subcategoría.'
      );
    }

    const idSet = new Set(uniqueIds);
    this.cachedProducts = this.cachedProducts.map((p) => {
      if (!idSet.has(p.id)) return p;
      const copy: Product = { ...p, updatedAt: now };
      delete copy.subcategory;
      delete copy.subcategoryId;
      return copy;
    });
    this.saveProductsToLocalStorage();
    this.notifyProductListeners();
    this.scheduleCatalogRevalidation();

    return uniqueIds.length;
  }

  /**
   * 1-Click inline update of an L.A. Cosmetics product's fulfillment availability status.
   * Synchronizes private /product_inventory/{id} and neutral catalogAvailability on /products/{id}.
   */
  async updateSupplierStatus(
    productId: string,
    supplierStatus: SupplierAvailabilityStatus
  ): Promise<ProductInventoryRecord> {
    this.ensureAdminAuthorized();
    const product = this.getProductById(productId);
    if (!product) {
      throw new Error('Producto no encontrado.');
    }

    const now = new Date().toISOString();
    const currentInv = this.getProductInventory(productId);
    const nextRecord = sanitizeForFirestore(
      normalizeInventoryRecord(productId, {
        ...currentInv,
        productId,
        source: 'la_cosmetics',
        supplierStatus,
        updatedAt: now,
      })
    );
    const nextCatalogAvailability = mapSupplierStatusToCatalogAvailability(supplierStatus);

    try {
      const { db, doc, writeBatch } = await getFirestoreSdk();
      const batch = writeBatch(db);
      batch.set(doc(db, 'product_inventory', productId), nextRecord);
      batch.set(
        doc(db, 'products', productId),
        sanitizeForFirestore({
          catalogAvailability: nextCatalogAvailability,
          stock: 0,
          updatedAt: now,
        }),
        { merge: true }
      );
      await batch.commit();
    } catch (error) {
      throw this.formatFirestoreAdminError(
        error,
        'No se pudo actualizar la disponibilidad del proveedor.'
      );
    }

    this.cachedInventory = { ...this.cachedInventory, [productId]: nextRecord };
    this.notifyInventoryListeners();

    this.cachedProducts = this.cachedProducts.map((p) =>
      p.id === productId
        ? {
            ...p,
            catalogAvailability: nextCatalogAvailability,
            stock: 0,
            updatedAt: now,
          }
        : p
    );
    this.saveProductsToLocalStorage();
    this.notifyProductListeners();
    this.scheduleCatalogRevalidation();

    return nextRecord;
  }

  /**
   * Bulk provenance update for multiple products simultaneously.
   * Preserves a single product record per item and backs up physical stock when switching to L.A. Cosmetics.
   */
  async bulkUpdateProductSource(
    productIds: string[],
    targetSource: ProductSource,
    supplierStatusMode: 'auto' | SupplierAvailabilityStatus = 'auto'
  ): Promise<number> {
    this.ensureAdminAuthorized();
    const uniqueIds = Array.from(new Set(productIds)).filter((pid) =>
      this.cachedProducts.some((p) => p.id === pid)
    );
    if (uniqueIds.length === 0) return 0;

    const now = new Date().toISOString();
    const nextInventoryUpdates: Record<string, ProductInventoryRecord> = {};
    const nextProductUpdates = new Map<
      string,
      { catalogAvailability: CatalogAvailability; stock: number; shades?: ProductShade[] }
    >();

    for (const pid of uniqueIds) {
      const prod = this.getProductById(pid)!;
      const currentInv = this.getProductInventory(pid);
      const hasShades = Array.isArray(prod.shades) && prod.shades.length > 0;

      if (targetSource === 'la_cosmetics') {
        const resolvedSupplierStatus: SupplierAvailabilityStatus =
          supplierStatusMode !== 'auto'
            ? supplierStatusMode
            : currentInv.source === 'la_cosmetics' && currentInv.supplierStatus
            ? currentInv.supplierStatus
            : prod.stock > 0
            ? 'disponible'
            : 'agotado_temporal';

        const backupStock =
          currentInv.source === 'nuestro_stock' && prod.stock > 0
            ? prod.stock
            : currentInv.physicalStockBackup;

        const invDoc = sanitizeForFirestore(
          normalizeInventoryRecord(pid, {
            productId: pid,
            source: 'la_cosmetics',
            supplierStatus: resolvedSupplierStatus,
            supplierCost: currentInv.supplierCost,
            physicalStockBackup: backupStock,
            updatedAt: now,
          })
        );
        nextInventoryUpdates[pid] = invDoc;

        const updatedShades = hasShades
          ? prod.shades!.map((s) => ({
              ...s,
              available: s.available !== undefined ? s.available : s.stock > 0,
              stock: 0,
            }))
          : undefined;

        nextProductUpdates.set(pid, {
          catalogAvailability: mapSupplierStatusToCatalogAvailability(resolvedSupplierStatus),
          stock: 0,
          ...(updatedShades ? { shades: updatedShades } : {}),
        });
      } else {
        const restoredStock =
          currentInv.source === 'la_cosmetics'
            ? Math.max(0, Number(currentInv.physicalStockBackup) || 0)
            : Math.max(0, Number(prod.stock) || 0);

        const invDoc = sanitizeForFirestore(
          normalizeInventoryRecord(pid, {
            productId: pid,
            source: 'nuestro_stock',
            supplierCost: currentInv.supplierCost,
            updatedAt: now,
          })
        );
        nextInventoryUpdates[pid] = invDoc;

        const updatedShades = hasShades
          ? prod.shades!.map((s) => {
              const copy: ProductShade = { ...s };
              delete copy.available;
              return copy;
            })
          : undefined;

        const nextStock =
          updatedShades && updatedShades.length > 0
            ? computeProductStock(updatedShades, restoredStock)
            : restoredStock;

        nextProductUpdates.set(pid, {
          catalogAvailability: 'in_stock',
          stock: nextStock,
          ...(updatedShades ? { shades: updatedShades } : {}),
        });
      }
    }

    try {
      const { db, doc, writeBatch } = await getFirestoreSdk();
      // 2 writes per product (product_inventory + products) -> chunk size 180 stays well below 500 batch limit
      const CHUNK_SIZE = 180;
      for (let i = 0; i < uniqueIds.length; i += CHUNK_SIZE) {
        const chunk = uniqueIds.slice(i, i + CHUNK_SIZE);
        const batch = writeBatch(db);
        for (const pid of chunk) {
          const invDoc = nextInventoryUpdates[pid];
          const prodPatch = nextProductUpdates.get(pid)!;
          batch.set(doc(db, 'product_inventory', pid), invDoc);
          batch.set(
            doc(db, 'products', pid),
            sanitizeForFirestore({
              catalogAvailability: prodPatch.catalogAvailability,
              stock: prodPatch.stock,
              ...(prodPatch.shades ? { shades: prodPatch.shades } : {}),
              updatedAt: now,
            }),
            { merge: true }
          );
        }
        await batch.commit();
      }
    } catch (error) {
      throw this.formatFirestoreAdminError(
        error,
        'No se pudo actualizar la procedencia de los productos seleccionados.'
      );
    }

    this.cachedInventory = { ...this.cachedInventory, ...nextInventoryUpdates };
    this.notifyInventoryListeners();

    this.cachedProducts = this.cachedProducts.map((p) => {
      const patch = nextProductUpdates.get(p.id);
      if (!patch) return p;
      return {
        ...p,
        catalogAvailability: patch.catalogAvailability,
        stock: patch.stock,
        ...(patch.shades ? { shades: patch.shades } : {}),
        updatedAt: now,
      };
    });
    this.saveProductsToLocalStorage();
    this.notifyProductListeners();
    this.scheduleCatalogRevalidation();

    return uniqueIds.length;
  }

  async addProduct(
    productData: Omit<Product, 'id' | 'createdAt' | 'updatedAt' | 'slug'>,
    inventoryConfig?: ProductInventoryInput
  ): Promise<Product> {
    this.ensureAdminAuthorized();

    const id = `prod-${Date.now().toString(36)}-${Math.random().toString(36).substring(2, 6)}`;
    const slug = productData.name
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '');

    const now = new Date().toISOString();
    const source: ProductSource =
      inventoryConfig?.source === 'la_cosmetics' ? 'la_cosmetics' : 'nuestro_stock';
    const isSupplier = source === 'la_cosmetics';
    const supplierStatus: SupplierAvailabilityStatus =
      inventoryConfig?.supplierStatus || 'disponible';

    const hasShades = Array.isArray(productData.shades) && productData.shades.length > 0;
    const processedShades: ProductShade[] | undefined = hasShades
      ? productData.shades!.map((s) => {
          if (isSupplier) {
            return {
              ...s,
              stock: 0,
              available: s.available !== false,
            };
          }
          const copy: ProductShade = {
            ...s,
            stock: Math.max(0, Number(s.stock) || 0),
          };
          delete copy.available;
          return copy;
        })
      : undefined;

    const computedStock = isSupplier
      ? 0
      : computeProductStock(processedShades, productData.stock);
    const catalogAvailability: CatalogAvailability = isSupplier
      ? mapSupplierStatusToCatalogAvailability(supplierStatus)
      : 'in_stock';
    const isRecognized = Boolean(productData.isRecognizedBrand && productData.brandId);

    const cleanedGallery = cleanGalleryImages(productData.galleryImages, productData.imageUrl);
    const rawProduct: Product = stripPrivateInventoryFields({
      ...productData,
      id,
      slug,
      isRecognizedBrand: isRecognized,
      variantType: productData.variantType || 'tono',
      shades: processedShades,
      stock: computedStock,
      catalogAvailability,
      createdAt: now,
      updatedAt: now,
    } as unknown as Record<string, unknown>) as unknown as Product;
    if (isRecognized && productData.brandId) {
      rawProduct.brandId = productData.brandId;
    } else {
      delete rawProduct.brandId;
    }
    if (productData.categoryId && String(productData.categoryId).trim()) {
      rawProduct.categoryId = String(productData.categoryId).trim();
    } else {
      delete rawProduct.categoryId;
    }
    if (productData.subcategory && String(productData.subcategory).trim()) {
      rawProduct.subcategory = String(productData.subcategory).trim();
    } else {
      delete rawProduct.subcategory;
    }
    if (productData.subcategoryId && String(productData.subcategoryId).trim()) {
      rawProduct.subcategoryId = String(productData.subcategoryId).trim();
    } else {
      delete rawProduct.subcategoryId;
    }
    if (cleanedGallery) {
      rawProduct.galleryImages = cleanedGallery;
    } else {
      delete rawProduct.galleryImages;
    }

    const newProduct: Product = sanitizeForFirestore(rawProduct);
    const invRecord: ProductInventoryRecord = sanitizeForFirestore(
      normalizeInventoryRecord(id, {
        productId: id,
        source,
        ...(isSupplier ? { supplierStatus } : {}),
        ...(typeof inventoryConfig?.supplierCost === 'number' && inventoryConfig.supplierCost > 0
          ? { supplierCost: inventoryConfig.supplierCost }
          : {}),
        updatedAt: now,
      })
    );

    try {
      const { db, doc, writeBatch } = await getFirestoreSdk();
      const batch = writeBatch(db);
      batch.set(doc(db, 'products', id), newProduct);
      batch.set(doc(db, 'product_inventory', id), invRecord);
      await batch.commit();
    } catch (error) {
      throw this.formatFirestoreAdminError(
        error,
        'No se pudo crear el producto en la base de datos.'
      );
    }

    // Deduplicate against id in case Firestore's local onSnapshot already emitted this write
    this.cachedProducts = this.dedupeById([
      newProduct,
      ...this.cachedProducts.filter((p) => p.id !== id),
    ]);
    this.saveProductsToLocalStorage();
    this.notifyProductListeners();

    this.cachedInventory = { ...this.cachedInventory, [id]: invRecord };
    this.notifyInventoryListeners();
    this.scheduleCatalogRevalidation();

    return newProduct;
  }

  async updateProduct(
    id: string,
    updates: Partial<Omit<Product, 'id' | 'createdAt'>>,
    inventoryConfig?: ProductInventoryInput
  ): Promise<Product> {
    this.ensureAdminAuthorized();

    const current = this.getProductById(id);
    if (!current) {
      throw new Error(`Producto ${id} no encontrado.`);
    }

    const now = new Date().toISOString();
    const currentInv = this.getProductInventory(id);
    const nextSource: ProductSource =
      inventoryConfig !== undefined ? inventoryConfig.source : currentInv.source;
    const isSupplier = nextSource === 'la_cosmetics';
    const nextSupplierStatus: SupplierAvailabilityStatus = isSupplier
      ? inventoryConfig?.supplierStatus || currentInv.supplierStatus || 'disponible'
      : 'disponible';

    const mergedShades = updates.shades !== undefined ? updates.shades : current.shades;
    const hasShades = Array.isArray(mergedShades) && mergedShades.length > 0;
    const processedShades: ProductShade[] = hasShades
      ? mergedShades!.map((s) => {
          if (isSupplier) {
            return {
              ...s,
              stock: 0,
              available: s.available !== false,
            };
          }
          const copy: ProductShade = {
            ...s,
            stock: Math.max(0, Number(s.stock) || 0),
          };
          delete copy.available;
          return copy;
        })
      : [];

    const rawStock = updates.stock !== undefined ? updates.stock : current.stock;
    const computedStock = isSupplier
      ? 0
      : hasShades
      ? computeProductStock(processedShades, rawStock)
      : Math.max(0, Number(rawStock) || 0);
    const catalogAvailability: CatalogAvailability = isSupplier
      ? mapSupplierStatusToCatalogAvailability(nextSupplierStatus)
      : 'in_stock';

    const nextName = updates.name ? updates.name.trim() : current.name;
    const fallbackSlug = nextName
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '');

    const nextIsRecognized =
      updates.isRecognizedBrand !== undefined
        ? Boolean(updates.isRecognizedBrand)
        : Boolean(current.isRecognizedBrand);
    const nextBrandId =
      updates.brandId !== undefined ? updates.brandId : current.brandId;
    const effectiveRecognized = Boolean(nextIsRecognized && nextBrandId);

    const nextImageUrl = updates.imageUrl !== undefined ? updates.imageUrl : current.imageUrl;
    const rawGalleryInput =
      updates.galleryImages !== undefined ? updates.galleryImages : current.galleryImages;
    const cleanedGallery = cleanGalleryImages(rawGalleryInput, nextImageUrl);

    const updatedRaw: Product = stripPrivateInventoryFields({
      ...current,
      ...updates,
      slug: current.slug || updates.slug || fallbackSlug,
      isRecognizedBrand: effectiveRecognized,
      variantType: updates.variantType || current.variantType || 'tono',
      shades: hasShades ? processedShades : [],
      stock: computedStock,
      catalogAvailability,
      updatedAt: now,
    } as unknown as Record<string, unknown>) as unknown as Product;

    if (effectiveRecognized && nextBrandId) {
      updatedRaw.brandId = nextBrandId;
    } else {
      delete updatedRaw.brandId;
    }

    if (updates.categoryId !== undefined) {
      if (String(updates.categoryId || '').trim()) {
        updatedRaw.categoryId = String(updates.categoryId).trim();
      } else {
        delete updatedRaw.categoryId;
      }
    }
    if (updates.subcategory !== undefined) {
      if (String(updates.subcategory || '').trim()) {
        updatedRaw.subcategory = String(updates.subcategory).trim();
      } else {
        delete updatedRaw.subcategory;
      }
    }
    if (updates.subcategoryId !== undefined) {
      if (String(updates.subcategoryId || '').trim()) {
        updatedRaw.subcategoryId = String(updates.subcategoryId).trim();
      } else {
        delete updatedRaw.subcategoryId;
      }
    }
    if (cleanedGallery) {
      updatedRaw.galleryImages = cleanedGallery;
    } else {
      delete updatedRaw.galleryImages;
    }

    if (updates.originalPrice === undefined && !('originalPrice' in updates)) {
      if (!current.originalPrice) {
        delete updatedRaw.originalPrice;
      }
    } else if (!updates.originalPrice) {
      delete updatedRaw.originalPrice;
    }

    const updated = sanitizeForFirestore(updatedRaw);

    let nextInvRecord: ProductInventoryRecord | null = null;
    if (inventoryConfig !== undefined) {
      const backupStock =
        isSupplier && currentInv.source === 'nuestro_stock' && current.stock > 0
          ? current.stock
          : isSupplier
          ? currentInv.physicalStockBackup
          : undefined;

      const resolvedCost =
        inventoryConfig.supplierCost !== undefined
          ? inventoryConfig.supplierCost > 0
            ? inventoryConfig.supplierCost
            : undefined
          : currentInv.supplierCost;

      nextInvRecord = sanitizeForFirestore(
        normalizeInventoryRecord(id, {
          productId: id,
          source: nextSource,
          ...(isSupplier ? { supplierStatus: nextSupplierStatus } : {}),
          ...(resolvedCost !== undefined ? { supplierCost: resolvedCost } : {}),
          ...(backupStock !== undefined ? { physicalStockBackup: backupStock } : {}),
          updatedAt: now,
        })
      );
    }

    // Diff guard: skip redundant Firestore write if neither product nor inventory fields actually changed
    const stripTimestamp = <T extends Record<string, unknown>>(obj: T) => {
      const copy = { ...obj };
      delete copy.updatedAt;
      return JSON.stringify(copy);
    };
    const productChanged =
      stripTimestamp(sanitizeForFirestore(current) as unknown as Record<string, unknown>) !==
      stripTimestamp(updated as unknown as Record<string, unknown>);
    const inventoryChanged =
      nextInvRecord !== null &&
      stripTimestamp(sanitizeForFirestore(currentInv) as unknown as Record<string, unknown>) !==
        stripTimestamp(nextInvRecord as unknown as Record<string, unknown>);

    if (!productChanged && !inventoryChanged) {
      return current;
    }

    try {
      const { db, doc, setDoc, writeBatch } = await getFirestoreSdk();
      if (productChanged && nextInvRecord && inventoryChanged) {
        const batch = writeBatch(db);
        batch.set(doc(db, 'products', id), updated);
        batch.set(doc(db, 'product_inventory', id), nextInvRecord);
        await batch.commit();
      } else if (productChanged) {
        await setDoc(doc(db, 'products', id), updated);
      } else if (nextInvRecord && inventoryChanged) {
        await setDoc(doc(db, 'product_inventory', id), nextInvRecord);
      }
    } catch (error) {
      throw this.formatFirestoreAdminError(
        error,
        'No se pudo actualizar el producto en la base de datos.'
      );
    }

    if (productChanged) {
      this.cachedProducts = this.dedupeById(
        this.cachedProducts.map((p) => (p.id === id ? updated : p))
      );
      this.saveProductsToLocalStorage();
      this.notifyProductListeners();
      this.scheduleCatalogRevalidation();
    }

    if (nextInvRecord && inventoryChanged) {
      this.cachedInventory = { ...this.cachedInventory, [id]: nextInvRecord };
      this.notifyInventoryListeners();
    }

    return productChanged ? updated : current;
  }

  async deleteProduct(id: string): Promise<boolean> {
    this.ensureAdminAuthorized();

    try {
      const { db, doc, writeBatch } = await getFirestoreSdk();
      const batch = writeBatch(db);
      batch.delete(doc(db, 'products', id));
      batch.delete(doc(db, 'product_inventory', id));
      await batch.commit();
    } catch (error) {
      throw this.formatFirestoreAdminError(
        error,
        'No se pudo eliminar el producto de la base de datos.'
      );
    }

    this.cachedProducts = this.cachedProducts.filter((p) => p.id !== id);
    this.saveProductsToLocalStorage();
    this.notifyProductListeners();
    this.scheduleCatalogRevalidation();

    if (this.cachedInventory[id]) {
      const nextInv = { ...this.cachedInventory };
      delete nextInv[id];
      this.cachedInventory = nextInv;
      this.notifyInventoryListeners();
    }

    return true;
  }

  async updateStock(id: string, newStock: number): Promise<Product> {
    const current = this.getProductById(id);
    const inv = this.getProductInventory(id);
    if (inv.source === 'la_cosmetics') {
      throw new Error(
        'Los productos de L.A. Cosmetics se gestionan por disponibilidad del proveedor, no por stock físico.'
      );
    }
    if (current && current.shades && current.shades.length > 0) {
      const currentTotal = computeProductStock(current.shades, current.stock);
      let remainingDelta = Math.max(0, newStock) - currentTotal;
      if (remainingDelta !== 0) {
        const updatedShades = current.shades.map((s) => ({ ...s }));
        if (remainingDelta > 0) {
          updatedShades[0].stock = Math.max(
            0,
            (Number(updatedShades[0].stock) || 0) + remainingDelta
          );
        } else {
          for (let i = updatedShades.length - 1; i >= 0 && remainingDelta < 0; i--) {
            const avail = Math.max(0, Number(updatedShades[i].stock) || 0);
            if (avail > 0) {
              const deduct = Math.min(avail, -remainingDelta);
              updatedShades[i].stock = avail - deduct;
              remainingDelta += deduct;
            }
          }
        }
        return this.updateProduct(id, { shades: updatedShades });
      }
    }
    return this.updateProduct(id, { stock: Math.max(0, newStock) });
  }

  getOrders(): Order[] {
    return this.cachedOrders;
  }

  private readPendingOrdersQueue(): Order[] {
    return pendingOrderQueue.readOrders();
  }

  private removePendingOrder(orderId: string) {
    pendingOrderQueue.remove(orderId);
  }

  /**
   * Constructs a strictly schema-compliant Order payload matching firestore.rules
   * and `/api/orders` constraints (zero Base64 images, exact arithmetic, safe doc size).
   */
  private normalizeOrderForPersistence(rawOrder: Order): Order | null {
    if (!rawOrder || typeof rawOrder !== 'object') return null;

    const id = String(rawOrder.id || '').trim();
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(id)) return null;

    const rawCust = rawOrder.customer;
    if (!rawCust || typeof rawCust !== 'object') return null;

    const fullName = String(rawCust.fullName || '').trim().slice(0, 120);
    const phone = String(rawCust.phone || '').trim().slice(0, 30);
    const department = String(rawCust.department || 'Atlántico').trim().slice(0, 80);
    const city = String(rawCust.city || '').trim().slice(0, 80);
    const address = String(rawCust.address || '').trim().slice(0, 240);
    const neighborhood = String(rawCust.neighborhood || '').trim().slice(0, 120);
    const cleanNotes =
      typeof rawCust.notes === 'string' ? rawCust.notes.trim().slice(0, 500) : '';

    if (
      fullName.length < 2 ||
      phone.length < 7 ||
      !department ||
      !city ||
      !address ||
      !neighborhood
    ) {
      return null;
    }

    const sanitizedCustomer: CustomerInfo = {
      fullName,
      phone,
      department,
      city,
      address,
      neighborhood,
      ...(cleanNotes ? { notes: cleanNotes } : {}),
    };

    if (!Array.isArray(rawOrder.items) || rawOrder.items.length < 1 || rawOrder.items.length > 500) {
      return null;
    }

    const cleanItems: Order['items'] = [];
    let exactSubtotal = 0;
    const compactImages = rawOrder.items.length > 60;

    for (const rawItem of rawOrder.items) {
      if (!rawItem || typeof rawItem !== 'object') return null;
      const productId = String(rawItem.productId || '').trim();
      const name = String(rawItem.name || '').trim().slice(0, 200);
      const price = Math.round(Number(rawItem.price));
      const quantity = Math.floor(Number(rawItem.quantity));
      const rawImg = String(rawItem.imageUrl || '').trim();
      // NEVER persist Base64 data URIs inside invoices; keep only safe remote/relative URLs <= 1000 chars
      const imageUrl =
        isBase64DataUrl(rawImg) || (compactImages && rawImg.length > 260)
          ? ''
          : rawImg.slice(0, 1000);

      if (
        !/^[a-zA-Z0-9_-]{1,128}$/.test(productId) ||
        name.length < 1 ||
        !Number.isFinite(price) ||
        price <= 0 ||
        price > 100000000 ||
        !Number.isInteger(quantity) ||
        quantity < 1 ||
        quantity > 10000
      ) {
        return null;
      }

      const variantType: 'tono' | 'aroma' | 'estilo' =
        rawItem.variantType === 'aroma' || rawItem.variantType === 'estilo'
          ? rawItem.variantType
          : 'tono';
      const fulfillmentType: 'stock' | 'catalog' =
        rawItem.fulfillmentType === 'catalog' ? 'catalog' : 'stock';

      let cleanShade: SelectedShade | undefined;
      if (rawItem.selectedShade && typeof rawItem.selectedShade === 'object') {
        const s = rawItem.selectedShade;
        cleanShade = {
          id: String(s.id || '').trim().slice(0, 128),
          name: String(s.name || '').trim().slice(0, 120),
          colorHex: String(s.colorHex || '#E8BFCB').trim().slice(0, 32),
          ...(typeof s.finish === 'string' && s.finish.trim()
            ? { finish: s.finish.trim().slice(0, 40) }
            : {}),
        };
      }

      exactSubtotal += price * quantity;
      cleanItems.push({
        productId,
        name,
        price,
        quantity,
        imageUrl,
        variantType,
        ...(cleanShade ? { selectedShade: cleanShade } : {}),
        fulfillmentType,
      });
    }

    if (!Number.isFinite(exactSubtotal) || exactSubtotal <= 0 || exactSubtotal > 1000000000) {
      return null;
    }

    const shippingCost = Math.max(
      0,
      Math.min(10000000, Math.round(Number(rawOrder.shippingCost) || 0))
    );
    const total = exactSubtotal + shippingCost;
    if (!Number.isFinite(total) || total <= 0 || total > 1000000000) {
      return null;
    }

    const now = new Date().toISOString();
    const createdAt =
      typeof rawOrder.createdAt === 'string' && rawOrder.createdAt.trim()
        ? rawOrder.createdAt.trim().slice(0, 64)
        : now;
    const updatedAt =
      typeof rawOrder.updatedAt === 'string' && rawOrder.updatedAt.trim()
        ? rawOrder.updatedAt.trim().slice(0, 64)
        : now;
    const statusNotes =
      typeof rawOrder.statusNotes === 'string' && rawOrder.statusNotes.trim()
        ? rawOrder.statusNotes.trim().slice(0, 1000)
        : '';

    return {
      id,
      customer: sanitizedCustomer,
      items: cleanItems,
      subtotal: exactSubtotal,
      shippingCost,
      total,
      status: 'pendiente',
      stockDeducted: false,
      ...(statusNotes ? { statusNotes } : {}),
      whatsappSent: false,
      createdAt,
      updatedAt,
    };
  }

  /**
   * Synchronous instant order preparation (<2ms, 0 network waits, 0 Firestore reads).
   * Guarantees WhatsApp opens immediately inside the shopper's tap/click gesture
   * even if Firebase is slow, exhausted, or completely offline.
   */
  prepareOrderInstant(
    customer: CustomerInfo,
    rawCartItems: RawCheckoutItem[]
  ): Order {
    if (!Array.isArray(rawCartItems) || rawCartItems.length === 0) {
      throw new Error('El carrito no puede estar vacío.');
    }

    const sanitizedCustomer: CustomerInfo = {
      fullName: String(customer?.fullName || '').trim().slice(0, 120),
      phone: String(customer?.phone || '').trim().slice(0, 30),
      department: String(customer?.department || 'Atlántico').trim().slice(0, 80),
      city: String(customer?.city || '').trim().slice(0, 80),
      address: String(customer?.address || '').trim().slice(0, 240),
      neighborhood: String(customer?.neighborhood || '').trim().slice(0, 120),
      ...(customer?.notes && String(customer.notes).trim()
        ? { notes: String(customer.notes).trim().slice(0, 500) }
        : {}),
    };

    if (
      sanitizedCustomer.fullName.length < 2 ||
      sanitizedCustomer.phone.replace(/[^0-9]/g, '').length < 7 ||
      !sanitizedCustomer.address ||
      !sanitizedCustomer.neighborhood ||
      !sanitizedCustomer.city
    ) {
      throw new Error('Por favor completa los datos de entrega requeridos.');
    }

    const currentProducts = this.getProducts();
    const liveSettings = this.getSettings();
    const verifiedItems: Order['items'] = [];
    let calculatedSubtotal = 0;

    for (const item of rawCartItems) {
      const safeQty = Math.floor(Number(item?.quantity));
      if (!Number.isInteger(safeQty) || safeQty < 1 || safeQty > 10000) {
        throw new Error('La cantidad de cada producto debe ser un número entero válido.');
      }

      const canonical = currentProducts.find((p) => p.id === item.productId);
      if (!canonical || !isCatalogProductAvailable(canonical)) {
        throw new Error(`El producto "${canonical?.name || item.productId}" ya no está disponible.`);
      }
      if (!Number.isFinite(canonical.price) || canonical.price <= 0) {
        throw new Error(`El precio de "${canonical.name}" no es válido en este momento.`);
      }

      let resolvedShade: SelectedShade | undefined;
      let shadeImageUrl = canonical.imageUrl;

      if (canonical.shades && canonical.shades.length > 0) {
        const matchingShade = item.selectedShade
          ? canonical.shades.find((s) => s.id === item.selectedShade?.id)
          : canonical.shades.find((s) => isCatalogShadeAvailable(canonical, s)) ||
            canonical.shades[0];

        if (!matchingShade || !isCatalogShadeAvailable(canonical, matchingShade)) {
          throw new Error(
            `El tono seleccionado para "${canonical.name}" ya no se encuentra disponible.`
          );
        }
        const maxQty = getMaxOrderQuantity(canonical, matchingShade);
        if (canonical.catalogAvailability !== 'available' && maxQty < safeQty) {
          throw new Error(
            `Cantidad no disponible para "${canonical.name} (${matchingShade.name})". Máximo permitido: ${maxQty}.`
          );
        }
        resolvedShade = {
          id: matchingShade.id,
          name: matchingShade.name,
          colorHex: matchingShade.colorHex,
          finish: matchingShade.finish,
        };
        if (matchingShade.imageUrl) {
          shadeImageUrl = matchingShade.imageUrl;
        }
      } else {
        const maxQty = getMaxOrderQuantity(canonical);
        if (canonical.catalogAvailability !== 'available' && maxQty < safeQty) {
          throw new Error(
            `Cantidad no disponible para "${canonical.name}". Máximo permitido: ${maxQty}.`
          );
        }
      }

      const fulfillmentType =
        canonical.catalogAvailability === 'available' ? 'catalog' : 'stock';
      const safeVariantType =
        canonical.variantType === 'aroma' || canonical.variantType === 'estilo'
          ? canonical.variantType
          : 'tono';
      const safeItemName = String(canonical.name || '').trim().slice(0, 200);
      const rawImg = String(shadeImageUrl || canonical.imageUrl || '').trim();
      const safeItemImage = isBase64DataUrl(rawImg) ? '' : rawImg.slice(0, 1000);
      const safeUnitPrice = Math.max(1, Math.round(Number(canonical.price)));

      calculatedSubtotal += safeUnitPrice * safeQty;
      verifiedItems.push({
        productId: canonical.id,
        name: safeItemName,
        price: safeUnitPrice,
        quantity: safeQty,
        imageUrl: safeItemImage,
        variantType: safeVariantType,
        selectedShade: resolvedShade,
        fulfillmentType,
      });
    }

    if (!Number.isFinite(calculatedSubtotal) || calculatedSubtotal <= 0) {
      throw new Error('No se pudo calcular un subtotal válido para el pedido.');
    }

    const cityShippingRate = Math.max(
      0,
      Math.round(Number(getCityShippingCost(liveSettings, sanitizedCustomer.city)) || 0)
    );
    const safeFreeShippingThreshold = Math.max(
      0,
      Math.round(Number(liveSettings.freeShippingThreshold) || 0)
    );
    const shippingCost =
      calculatedSubtotal >= safeFreeShippingThreshold ? 0 : cityShippingRate;
    const finalTotal = calculatedSubtotal + shippingCost;

    // Generate high-entropy unpredictable order reference preserved across any retries
    const idAlphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const generateRandomCode = (len: number): string => {
      const bytes = new Uint8Array(len);
      if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
        crypto.getRandomValues(bytes);
      } else {
        for (let i = 0; i < len; i++) {
          bytes[i] = Math.floor(Math.random() * 256);
        }
      }
      let out = '';
      for (let i = 0; i < len; i++) {
        out += idAlphabet[bytes[i] % idAlphabet.length];
      }
      return out;
    };

    let orderId = '';
    do {
      orderId = `DLZ-2026-${generateRandomCode(8)}`;
    } while (this.cachedOrders.some((o) => o.id === orderId));

    const now = new Date().toISOString();

    const newOrder: Order = sanitizeForFirestore({
      id: orderId,
      customer: sanitizedCustomer,
      items: verifiedItems,
      subtotal: calculatedSubtotal,
      shippingCost,
      total: finalTotal,
      status: 'pendiente',
      stockDeducted: false,
      statusNotes: 'Pedido generado por tienda web Dulzara. Pendiente por confirmación de pago/envío.',
      whatsappSent: false,
      createdAt: now,
      updatedAt: now,
    });

    const normalized = this.normalizeOrderForPersistence(newOrder) || newOrder;

    // Immediately keep in local pending queue BEFORE background dispatch so immediate tab closure
    // or crash never loses the order record! Removed immediately once server confirms persistence.
    pendingOrderQueue.enqueue(normalized, rawCartItems);

    if (this.hasLoadedOrdersInSession) {
      this.cachedOrders = this.sortOrdersNewestFirst([
        normalized,
        ...this.cachedOrders.filter((o) => o.id !== orderId),
      ]);
      this.notifyOrderListeners();
    }

    return normalized;
  }

  /**
   * Sends an order via `/api/orders` (using `keepalive: true` so it survives immediate tab close
   * after WhatsApp opens!) and falls back to lazy Firestore `setDoc` only in local Vite dev where
   * `/api/orders` returns 404. Never blocks or throws to the customer UI.
   */
  async submitOrderInBackground(
    order: Order,
    rawCartItems: RawCheckoutItem[],
    honeypot = ''
  ): Promise<{ synced: boolean; deduplicated?: boolean; errorKind?: 'transient' | 'quota' | 'permanent' }> {
    const normalized = this.normalizeOrderForPersistence(order);
    if (!normalized) {
      pendingOrderQueue.enqueue(order, rawCartItems, {
        kind: 'permanent',
        code: 'invalid-argument',
        message: 'Order payload failed local normalization.',
      });
      return { synced: false, errorKind: 'permanent' };
    }

    // If global write-quota cooldown is active, skip network attempt to avoid retry storms
    if (pendingOrderQueue.isWriteQuotaCooldownActive()) {
      pendingOrderQueue.enqueue(normalized, rawCartItems, {
        kind: 'quota',
        code: 'quota-cooldown',
        message: 'En espera por enfriamiento de cuota de escritura.',
      });
      return { synced: false, errorKind: 'quota' };
    }

    // 1. Primary path: server-validated `/api/orders` with `keepalive: true`
    if (typeof fetch === 'function') {
      try {
        const bodyJson = JSON.stringify({
          orderId: normalized.id,
          customer: normalized.customer,
          items: rawCartItems,
          _hp: honeypot,
        });
        // Fetch `keepalive` supports up to ~64 KiB; enable automatically for payloads under 60 KiB
        const useKeepalive = bodyJson.length < 60_000;
        const res = await fetch('/api/orders', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: bodyJson,
          ...(useKeepalive ? { keepalive: true } : {}),
        });

        const contentType = res.headers.get('content-type') || '';
        const isJson = contentType.includes('application/json');

        if (res.ok && isJson) {
          const data = (await res.json()) as {
            ok?: boolean;
            persisted?: boolean;
            deduplicated?: boolean;
            backupSent?: boolean;
            order?: Order;
            errorKind?: 'transient' | 'quota' | 'permanent';
            errorCode?: string;
            error?: string;
          };

          if (data.persisted || data.deduplicated) {
            pendingOrderQueue.remove(normalized.id);
            if (data.order && this.hasLoadedOrdersInSession) {
              this.cachedOrders = this.sortOrdersNewestFirst([
                data.order,
                ...this.cachedOrders.filter((o) => o.id !== normalized.id),
              ]);
              this.notifyOrderListeners();
            }
            return { synced: true, deduplicated: Boolean(data.deduplicated) };
          }

          // Server accepted WhatsApp handoff in degraded mode (e.g. Firestore quota/outage)
          const kind =
            data.errorKind || classifyOrderError(data.errorCode, res.status, data.error);
          pendingOrderQueue.enqueue(data.order || normalized, rawCartItems, {
            kind,
            code: data.errorCode || 'server-degraded',
            message: data.error || 'Firestore temporalmente no disponible.',
          });
          return { synced: false, errorKind: kind };
        }

        // Only fall through to direct Firestore SDK when `/api/orders` does NOT exist (404 in local Vite dev)
        if (res.status !== 404) {
          let errCode = `http-${res.status}`;
          let errMsg = `HTTP ${res.status}`;
          if (isJson) {
            try {
              const errData = (await res.json()) as { code?: string; error?: string };
              if (errData.code) errCode = errData.code;
              if (errData.error) errMsg = errData.error;
            } catch {
              // Ignored
            }
          }
          const kind = classifyOrderError(errCode, res.status, errMsg);
          pendingOrderQueue.enqueue(normalized, rawCartItems, {
            kind,
            code: errCode,
            message: errMsg,
          });
          return { synced: false, errorKind: kind };
        }
      } catch (networkErr) {
        const message = networkErr instanceof Error ? networkErr.message : String(networkErr);
        pendingOrderQueue.enqueue(normalized, rawCartItems, {
          kind: 'transient',
          code: 'network-error',
          message,
        });
        return { synced: false, errorKind: 'transient' };
      }
    }

    // 2. Local dev fallback ONLY when `/api/orders` returned 404
    return this.persistOrderDirectToFirestoreFallback(normalized, rawCartItems);
  }

  private async persistOrderDirectToFirestoreFallback(
    normalized: Order,
    rawCartItems: RawCheckoutItem[]
  ): Promise<{ synced: boolean; deduplicated?: boolean; errorKind?: 'transient' | 'quota' | 'permanent' }> {
    try {
      const { db, doc, setDoc } = await getFirestoreSdk();
      await Promise.race([
        setDoc(doc(db, 'orders', normalized.id), normalized),
        new Promise<never>((_, reject) =>
          setTimeout(() => {
            const err = new Error('Tiempo de espera agotado al registrar el pedido.');
            (err as { code?: string }).code = 'deadline-exceeded';
            reject(err);
          }, 6000)
        ),
      ]);
      pendingOrderQueue.remove(normalized.id);
      return { synced: true };
    } catch (error: unknown) {
      const errCode = (error as { code?: string })?.code || '';
      const errMsg = error instanceof Error ? error.message : String(error);
      if (errCode === 'already-exists') {
        pendingOrderQueue.remove(normalized.id);
        return { synced: true, deduplicated: true };
      }
      const kind = classifyOrderError(errCode, undefined, errMsg);
      pendingOrderQueue.enqueue(normalized, rawCartItems, {
        kind,
        code: errCode || 'firestore-error',
        message: errMsg,
      });
      return { synced: false, errorKind: kind };
    }
  }

  /**
   * Flushes due entries from `dulzara_pending_orders_v1` respecting exponential backoff,
   * global write-quota cooldown, and NEVER silently discarding permanent_error entries.
   */
  async flushPendingOrders(options?: { ignoreCooldown?: boolean }): Promise<void> {
    const dueEntries = pendingOrderQueue.getDueEntries(options);
    if (dueEntries.length === 0) return;

    if (this.pendingOrderFlushInflight) {
      return this.pendingOrderFlushInflight;
    }

    this.pendingOrderFlushInflight = (async () => {
      try {
        for (const entry of dueEntries) {
          if (!options?.ignoreCooldown && pendingOrderQueue.isWriteQuotaCooldownActive()) {
            break;
          }
          const result = await this.submitOrderInBackground(entry.order, entry.rawItems);
          if (result.errorKind === 'quota') {
            // Stop immediately on quota exhaustion — zero retry storms!
            break;
          }
        }
      } finally {
        this.pendingOrderFlushInflight = null;
      }
    })();

    return this.pendingOrderFlushInflight;
  }

  /**
   * Backwards-compatible async wrapper around instant preparation + parallel background submission.
   */
  async createOrder(
    customer: CustomerInfo,
    rawCartItems: RawCheckoutItem[]
  ): Promise<{ order: Order }> {
    const order = this.prepareOrderInstant(customer, rawCartItems);
    void this.submitOrderInBackground(order, rawCartItems);
    return { order };
  }

  /**
   * Atomic Transactional Order Status & Inventory Update (`runTransaction`):
   * - Reads LIVE `orders/{orderId}` and LIVE affected `products/{productId}` INSIDE the Firestore
   *   transaction before deciding whether stock should be deducted or restored.
   * - Prevents duplicate stock deduction if two admins click "Confirmar" simultaneously on
   *   different devices (`stockDeducted` transitions atomically `false -> true` exactly once!).
   * - Moving between active statuses (`confirmado` -> `enviado`) does not deduct again.
   * - Moving from active status back to `pendiente` atomically restores stock once.
   */
  async updateOrderStatus(orderId: string, status: OrderStatus, notes?: string): Promise<Order> {
    this.ensureAdminAuthorized();

    const existingOrder = this.cachedOrders.find((o) => o.id === orderId);
    if (!existingOrder) {
      throw new Error(`Pedido ${orderId} no encontrado.`);
    }

    const now = new Date().toISOString();
    let committedOrder: Order = existingOrder;
    const committedProducts = new Map<string, Product>();

    try {
      const { db, doc, runTransaction } = await getFirestoreSdk();

      await runTransaction(db, async (tx) => {
        const orderRef = doc(db, 'orders', orderId);
        const orderSnap = await tx.get(orderRef);
        if (!orderSnap.exists()) {
          throw new Error(`El pedido ${orderId} ya no existe en Firebase.`);
        }

        const liveOrder = {
          ...(orderSnap.data() as Order),
          id: orderId,
        };
        const liveOldStatus = liveOrder.status;
        const liveWasStockDeducted =
          liveOrder.stockDeducted !== undefined
            ? Boolean(liveOrder.stockDeducted)
            : liveOldStatus !== 'pendiente';
        const willStockBeDeducted = status !== 'pendiente';
        const stockDeltaFactor =
          !liveWasStockDeducted && willStockBeDeducted
            ? -1
            : liveWasStockDeducted && !willStockBeDeducted
            ? 1
            : 0;

        const nextStatusNotes = notes !== undefined ? notes : liveOrder.statusNotes;
        if (liveOldStatus === status && notes === undefined && liveWasStockDeducted === willStockBeDeducted) {
          committedOrder = liveOrder;
          return;
        }

        const productUpdates: {
          ref: import('firebase/firestore').DocumentReference;
          updatedProd: Product;
          patch: Record<string, unknown>;
        }[] = [];

        if (stockDeltaFactor !== 0) {
          // Identify all unique physical-stock products referenced by this order
          const targetProductIds = new Set<string>();
          for (const item of liveOrder.items || []) {
            if (resolveOrderItemSource(item) !== 'nuestro_stock') continue;
            if (item.productId) {
              const currentInv = this.getProductInventory(item.productId);
              if (currentInv.source !== 'la_cosmetics') {
                targetProductIds.add(item.productId);
              }
            }
          }

          // Firestore transactions require ALL reads before ANY writes
          const liveProductSnaps = await Promise.all(
            Array.from(targetProductIds).map(async (pid) => {
              const ref = doc(db, 'products', pid);
              const snap = await tx.get(ref);
              return { pid, ref, snap };
            })
          );

          for (const { pid, ref, snap } of liveProductSnaps) {
            if (!snap.exists()) continue;
            const liveProd = normalizeProductWithShades({
              ...(snap.data() as Product),
              id: pid,
            });
            if (liveProd.catalogAvailability === 'available') continue;

            const matchingOrderItems = (liveOrder.items || []).filter(
              (it) => resolveOrderItemSource(it) === 'nuestro_stock' && it.productId === pid
            );
            if (matchingOrderItems.length === 0) continue;

            let nextShades =
              Array.isArray(liveProd.shades) && liveProd.shades.length > 0
                ? liveProd.shades.map((s) => ({ ...s }))
                : undefined;
            let nextStock = Math.max(0, Number(liveProd.stock) || 0);

            for (const item of matchingOrderItems) {
              const qty = Math.max(0, Number(item.quantity) || 0);
              if (qty === 0) continue;
              const delta = stockDeltaFactor * qty;

              if (nextShades && nextShades.length > 0) {
                let targetIndex = -1;
                if (item.selectedShade?.id) {
                  targetIndex = nextShades.findIndex((s) => s.id === item.selectedShade?.id);
                }
                if (targetIndex === -1 && item.selectedShade?.name) {
                  const targetShadeName = item.selectedShade.name.trim().toLowerCase();
                  targetIndex = nextShades.findIndex(
                    (s) => s.name.trim().toLowerCase() === targetShadeName
                  );
                }
                if (targetIndex === -1) {
                  targetIndex =
                    delta < 0
                      ? nextShades.findIndex((s) => (Number(s.stock) || 0) > 0)
                      : 0;
                  if (targetIndex === -1) targetIndex = 0;
                }

                nextShades = nextShades.map((s, idx) =>
                  idx === targetIndex
                    ? { ...s, stock: Math.max(0, (Number(s.stock) || 0) + delta) }
                    : s
                );
                nextStock = computeProductStock(nextShades, nextStock);
              } else {
                nextStock = Math.max(0, nextStock + delta);
              }
            }

            const updatedProd: Product = {
              ...liveProd,
              ...(nextShades ? { shades: nextShades } : {}),
              stock: nextStock,
              updatedAt: now,
            };
            productUpdates.push({
              ref,
              updatedProd,
              patch: sanitizeForFirestore({
                stock: updatedProd.stock,
                ...(updatedProd.shades ? { shades: updatedProd.shades } : {}),
                updatedAt: now,
              }),
            });
          }
        }

        // Perform all transactional writes atomically
        for (const item of productUpdates) {
          tx.set(item.ref, item.patch, { merge: true });
          committedProducts.set(item.updatedProd.id, item.updatedProd);
        }

        const nextOrderPatch = sanitizeForFirestore({
          status,
          stockDeducted: willStockBeDeducted,
          ...(nextStatusNotes !== undefined ? { statusNotes: nextStatusNotes } : {}),
          updatedAt: now,
        });
        tx.set(orderRef, nextOrderPatch, { merge: true });

        committedOrder = {
          ...liveOrder,
          status,
          stockDeducted: willStockBeDeducted,
          statusNotes: nextStatusNotes,
          updatedAt: now,
        };
      });
    } catch (firestoreErr) {
      throw this.formatFirestoreAdminError(
        firestoreErr,
        'No se pudo actualizar el estado del pedido en Firebase.'
      );
    }

    if (committedProducts.size > 0) {
      this.cachedProducts = this.cachedProducts.map(
        (p) => committedProducts.get(p.id) || p
      );
      this.saveProductsToLocalStorage();
      this.notifyProductListeners();
      this.scheduleCatalogRevalidation();
    }

    this.cachedOrders = this.cachedOrders.map((o) =>
      o.id === orderId ? committedOrder : o
    );
    if (committedOrder.updatedAt && committedOrder.updatedAt > this.ordersWatermarkIso) {
      this.ordersWatermarkIso = committedOrder.updatedAt;
    }
    this.notifyOrderListeners();

    return committedOrder;
  }

  async deleteOrder(orderId: string): Promise<boolean> {
    this.ensureAdminAuthorized();

    try {
      const { db, doc, deleteDoc } = await getFirestoreSdk();
      await deleteDoc(doc(db, 'orders', orderId));
    } catch (error) {
      throw this.formatFirestoreAdminError(
        error,
        'No se pudo eliminar el pedido en Firebase.'
      );
    }

    this.removePendingOrder(orderId);
    this.cachedOrders = this.cachedOrders.filter((o) => o.id !== orderId);
    if (this.ordersServerCount > 0) {
      this.ordersServerCount -= 1;
    }
    this.notifyOrderListeners();
    return true;
  }

  async resetCatalogToDefault(): Promise<void> {
    this.ensureAdminAuthorized();
    const snap = await import('../data/catalogSnapshot');
    this.cachedProducts = snap.INITIAL_PRODUCTS.map((p) => normalizeProductWithShades(p));
    this.saveProductsToLocalStorage();
    this.notifyProductListeners();
    await this.seedCatalogToFirestore();
    this.scheduleCatalogRevalidation();
  }

  getSettings(): StoreSettings {
    return this.cachedSettings;
  }

  async saveSettings(newSettings: Partial<StoreSettings>): Promise<StoreSettings> {
    this.ensureAdminAuthorized();
    const normalized = normalizeStoreSettings({ ...this.cachedSettings, ...newSettings });
    const merged = sanitizeForFirestore(normalized);

    // No-op diff guard: avoid burning Firestore write units when nothing changed
    if (JSON.stringify(sanitizeForFirestore(this.cachedSettings)) === JSON.stringify(merged)) {
      return this.cachedSettings;
    }

    try {
      const { db, doc, setDoc } = await getFirestoreSdk();
      await setDoc(doc(db, 'settings', 'store'), merged, { merge: true });
    } catch (error) {
      throw this.formatFirestoreAdminError(
        error,
        'No se pudo guardar la configuración de la tienda en Firebase.'
      );
    }

    this.cachedSettings = merged;
    safeLocalStorage.setItem('dulzara_settings_v1', JSON.stringify(merged));
    this.notifySettingsListeners();
    this.scheduleCatalogRevalidation();

    return merged;
  }

  /**
   * One-click non-destructive migration of all Base64 (`data:image/...`) images stored in Firestore
   * (products, gallery, shades, brands, categories, subcategories, hero) to Cloudinary CDN URLs.
   */
  async migrateImagesToCloudinary(
    onProgress?: (status: { current: number; total: number; label: string }) => void
  ): Promise<{ migratedImages: number; updatedDocs: number; failed: number; savedKB: number }> {
    this.ensureAdminAuthorized();
    const { db, doc, setDoc } = await getFirestoreSdk();

    const productsWithBase64 = this.cachedProducts.filter(
      (p) =>
        isBase64DataUrl(p.imageUrl) ||
        (Array.isArray(p.galleryImages) && p.galleryImages.some((g) => isBase64DataUrl(g))) ||
        (Array.isArray(p.shades) && p.shades.some((s) => isBase64DataUrl(s.imageUrl)))
    );
    const brandsWithBase64 = this.cachedBrands.filter((b) => isBase64DataUrl(b.logoUrl));
    const categoriesWithBase64 = this.hasFirestoreCategories
      ? this.cachedCategories.filter(
          (c) =>
            isBase64DataUrl(c.imageUrl) ||
            (Array.isArray(c.subcategories) &&
              c.subcategories.some((s) => isBase64DataUrl(s.imageUrl)))
        )
      : [];
    const heroIsBase64 = isBase64DataUrl(this.cachedSettings.heroImageUrl);

    const totalTasks =
      productsWithBase64.length +
      brandsWithBase64.length +
      categoriesWithBase64.length +
      (heroIsBase64 ? 1 : 0);

    let current = 0;
    let migratedImages = 0;
    let updatedDocs = 0;
    let failed = 0;
    let savedBytes = 0;

    // 1. Products (main + gallery + shades)
    let updatedProductsCount = 0;
    for (const product of productsWithBase64) {
      current += 1;
      onProgress?.({ current, total: totalTasks, label: `Producto: ${product.name}` });
      try {
        let nextMainUrl = product.imageUrl;
        if (isBase64DataUrl(nextMainUrl)) {
          const uploaded = await uploadToCloudinary(nextMainUrl, 'dulzara/products');
          savedBytes += Math.max(0, nextMainUrl.length - uploaded.length);
          nextMainUrl = uploaded;
          migratedImages += 1;
        }

        let nextGallery = product.galleryImages;
        if (Array.isArray(product.galleryImages) && product.galleryImages.length > 0) {
          const updatedGallery: string[] = [];
          for (const gUrl of product.galleryImages) {
            if (isBase64DataUrl(gUrl)) {
              const uploaded = await uploadToCloudinary(gUrl, 'dulzara/products');
              savedBytes += Math.max(0, gUrl.length - uploaded.length);
              updatedGallery.push(uploaded);
              migratedImages += 1;
            } else {
              updatedGallery.push(gUrl);
            }
          }
          nextGallery = updatedGallery;
        }

        let nextShades = product.shades;
        if (Array.isArray(product.shades) && product.shades.length > 0) {
          const updatedShades: ProductShade[] = [];
          for (const shade of product.shades) {
            if (isBase64DataUrl(shade.imageUrl)) {
              const uploaded = await uploadToCloudinary(shade.imageUrl!, 'dulzara/shades');
              savedBytes += Math.max(0, shade.imageUrl!.length - uploaded.length);
              updatedShades.push({ ...shade, imageUrl: uploaded });
              migratedImages += 1;
            } else {
              updatedShades.push(shade);
            }
          }
          nextShades = updatedShades;
        }

        const updatedProduct = normalizeProductWithShades(
          sanitizeForFirestore({
            ...product,
            imageUrl: nextMainUrl,
            ...(nextGallery ? { galleryImages: nextGallery } : {}),
            ...(nextShades ? { shades: nextShades } : {}),
            updatedAt: new Date().toISOString(),
          })
        );

        await setDoc(doc(db, 'products', product.id), sanitizeForFirestore(updatedProduct));
        this.cachedProducts = this.cachedProducts.map((p) =>
          p.id === product.id ? updatedProduct : p
        );
        updatedProductsCount += 1;
        updatedDocs += 1;
      } catch (err) {
        console.warn(`Cloudinary migration skipped for product ${product.id}:`, err);
        failed += 1;
      }
    }

    if (updatedProductsCount > 0) {
      this.saveProductsToLocalStorage();
      this.notifyProductListeners();
    }

    // 2. Brands
    for (const brand of brandsWithBase64) {
      current += 1;
      onProgress?.({ current, total: totalTasks, label: `Marca: ${brand.name}` });
      try {
        const uploaded = await uploadToCloudinary(brand.logoUrl, 'dulzara/brands');
        savedBytes += Math.max(0, brand.logoUrl.length - uploaded.length);
        await this.updateBrand(brand.id, { logoUrl: uploaded });
        migratedImages += 1;
        updatedDocs += 1;
      } catch (err) {
        console.warn(`Cloudinary migration skipped for brand ${brand.id}:`, err);
        failed += 1;
      }
    }

    // 3. Categories & Subcategories
    let updatedCategoriesCount = 0;
    for (const cat of categoriesWithBase64) {
      current += 1;
      onProgress?.({ current, total: totalTasks, label: `Categoría: ${cat.name}` });
      try {
        let nextImageUrl = cat.imageUrl;
        if (isBase64DataUrl(nextImageUrl)) {
          const uploaded = await uploadToCloudinary(nextImageUrl!, 'dulzara/categories');
          savedBytes += Math.max(0, nextImageUrl!.length - uploaded.length);
          nextImageUrl = uploaded;
          migratedImages += 1;
        }

        const nextSubs: SubcategoryItem[] = [];
        for (const sub of cat.subcategories || []) {
          if (isBase64DataUrl(sub.imageUrl)) {
            const uploaded = await uploadToCloudinary(sub.imageUrl!, 'dulzara/categories');
            savedBytes += Math.max(0, sub.imageUrl!.length - uploaded.length);
            nextSubs.push({ ...sub, imageUrl: uploaded });
            migratedImages += 1;
          } else {
            nextSubs.push(sub);
          }
        }

        const now = new Date().toISOString();
        const updatedCat: CategoryItem = sanitizeForFirestore({
          id: cat.id,
          name: cat.name,
          slug: cat.slug,
          order: cat.order,
          ...(cat.description ? { description: cat.description } : {}),
          ...(nextImageUrl ? { imageUrl: nextImageUrl } : {}),
          subcategories: nextSubs,
          createdAt: cat.createdAt || now,
          updatedAt: now,
        });

        await setDoc(doc(db, 'categories', cat.id), updatedCat);
        this.cachedCategories = this.cachedCategories.map((c) =>
          c.id === cat.id ? updatedCat : c
        );
        updatedCategoriesCount += 1;
        updatedDocs += 1;
      } catch (err) {
        console.warn(`Cloudinary migration skipped for category ${cat.id}:`, err);
        failed += 1;
      }
    }

    if (updatedCategoriesCount > 0) {
      this.cachedCategories = [...this.cachedCategories].sort((a, b) => a.order - b.order);
      this.saveCategoriesToLocalStorage();
      this.notifyCategoryListeners();
    }

    // 4. Hero image
    if (heroIsBase64 && this.cachedSettings.heroImageUrl) {
      current += 1;
      onProgress?.({ current, total: totalTasks, label: 'Imagen principal (Hero)' });
      try {
        const uploaded = await uploadToCloudinary(
          this.cachedSettings.heroImageUrl,
          'dulzara/hero'
        );
        savedBytes += Math.max(0, this.cachedSettings.heroImageUrl.length - uploaded.length);
        await this.saveSettings({ heroImageUrl: uploaded });
        migratedImages += 1;
        updatedDocs += 1;
      } catch (err) {
        console.warn('Cloudinary migration skipped for hero image:', err);
        failed += 1;
      }
    }

    if (updatedDocs > 0) {
      this.scheduleCatalogRevalidation();
    }

    return {
      migratedImages,
      updatedDocs,
      failed,
      savedKB: Math.round(savedBytes / 1024),
    };
  }
}

export const storeService = new StoreService();


