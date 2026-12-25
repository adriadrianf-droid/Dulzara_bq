import { isBase64DataUrl, uploadToCloudinary } from '../utils/imageStorage';
import {
  Product,
  Brand,
  CategoryItem,
  SubcategoryItem,
  OFFICIAL_CATEGORIES,
  Order,
  OrderStockDeductionEntry,
  CustomerInfo,
  StoreSettings,
  OrderStatus,
  SelectedShade,
  ProductShade,
  ProductSource,
  SupplierAvailabilityStatus,
  ProductInventoryRecord,
  CatalogAvailability,
  AppliedCoupon,
  OrderAttribution,
} from '../types/store';
import { computeOrderPricing, type OrderPricingResult } from '../../api/_lib/pricing';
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
  classifyServerOrderResponse,
  getUtf8ByteLength,
  RawCheckoutItem,
  OrderSyncErrorKind,
  ServerOrderApiResponseLike,
  PENDING_ORDERS_STORAGE_KEY,
  WRITE_COOLDOWN_STORAGE_KEY,
} from './pendingOrderQueue';

export interface ProductInventoryInput {
  source: ProductSource;
  supplierStatus?: SupplierAvailabilityStatus;
  supplierCost?: number;
}

export type AdminTabKey =
  | 'pedidos'
  | 'reportes'
  | 'productos'
  | 'categorias'
  | 'marcas'
  | 'cupones'
  | 'landings'
  | 'configuracion';

export type OrdersLoadStatus = 'idle' | 'loading' | 'loaded' | 'stale_error' | 'error';

export type OrdersSyncErrorKind = 'quota' | 'network' | 'permission' | 'unknown';

export interface OrdersSyncMeta {
  status: OrdersLoadStatus;
  hasLoaded: boolean;
  lastSyncAt: number;
  totalLoaded: number;
  lastDeltaCount: number;
  lastDeletedCount: number;
  lastMode: 'none' | 'full' | 'incremental';
  truncated: boolean;
  pendingLocalCount: number;
  errorMessage?: string;
  errorKind?: OrdersSyncErrorKind;
}

export interface SubmitOrderBackgroundResult {
  synced: boolean;
  deduplicated?: boolean;
  remoteBackupSent?: boolean;
  errorKind?: OrderSyncErrorKind;
  errorMessage?: string;
  priceMismatch?: boolean;
  serverTotal?: number;
  serverSubtotal?: number;
  serverDiscount?: number;
  couponCode?: string;
  clientQuotedTotal?: number;
  order?: Order;
}

export interface CouponValidationClientResult {
  ok: boolean;
  coupon?: AppliedCoupon;
  pricing?: OrderPricingResult;
  error?: string;
  errorCode?: string;
}

export async function validateCouponCode(
  code: string,
  subtotal: number,
  city = 'Barranquilla'
): Promise<CouponValidationClientResult> {
  const normalized = String(code || '').trim().toUpperCase();
  if (!normalized) {
    return { ok: false, error: 'Ingresa un código de cupón.' };
  }
  try {
    const res = await fetch('/api/coupon-validate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ code: normalized, subtotal: Math.round(subtotal), city }),
    });
    const data = (await res.json().catch(() => null)) as {
      ok?: boolean;
      coupon?: AppliedCoupon;
      pricing?: OrderPricingResult;
      error?: string;
      errorCode?: string;
    } | null;
    if (res.ok && data?.ok && data.coupon) {
      return {
        ok: true,
        coupon: { ...data.coupon, kind: 'coupon' },
        pricing: data.pricing,
      };
    }
    return {
      ok: false,
      error: data?.error || 'Cupón no válido',
      errorCode: data?.errorCode,
    };
  } catch {
    return {
      ok: false,
      error: 'No pudimos validar tu cupón en este momento.',
      errorCode: 'network-error',
    };
  }
}

export type OrderIntegrityTrustStatus =
  | 'verified'
  | 'tampered'
  | 'pending_manual_review'
  | 'verification_unavailable';

export interface OrderServerIntegrityCheck {
  verified: boolean;
  status: OrderIntegrityTrustStatus;
  reason: string;
  fingerprint?: string;
}

export function getEffectiveOrderTrustStatus(
  order: Order,
  serverCheck?: OrderServerIntegrityCheck
): OrderIntegrityTrustStatus {
  const rawTag = String(order.integrityTag || '').trim();
  // 1. Missing signature (legacy or unsigned order) -> always pending_manual_review
  if (!rawTag) {
    return 'pending_manual_review';
  }

  // 2. Signed order: NEVER reuse a serverCheck whose fingerprint doesn't match current commercial data
  if (serverCheck) {
    if (
      serverCheck.fingerprint &&
      serverCheck.fingerprint !== buildOrderIntegrityFingerprint(order)
    ) {
      return 'verification_unavailable';
    }
    return serverCheck.status;
  }

  // 3. Signed order without a matching server verdict yet -> verification unavailable/pending
  return 'verification_unavailable';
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
  heroImageUrl: '/assets/aistudio/dulzara_hero_current.webp',
};

export const DEFAULT_SETTINGS: StoreSettings = {
  brandName: 'DULZARA',
  whatsappNumber: '573122568522',
  freeShippingThreshold: 90000,
  standardShippingCost: 10000,
  barranquillaShippingCost: 10000,
  soledadShippingCost: 15000,
  instagramHandle: '@dulzara_bq',
  contactEmail: 'dulzara.bq@gmail.com',
  cityOrigin: 'Barranquilla Atlántico, Colombia',
  ...DEFAULT_HERO_SETTINGS,
};

/**
 * Exact 20-key allowlist enforced by `isValidStoreSettings(data)` in `firestore.rules`.
 * Any extra key (such as `id: "store"` injected by `/api/catalog` or `catalog-backup.json`)
 * MUST be stripped before writing to `settings/store` or Firestore rejects with `permission-denied`.
 */
export const FIRESTORE_STORE_SETTINGS_ALLOWLIST = [
  'brandName',
  'whatsappNumber',
  'freeShippingThreshold',
  'standardShippingCost',
  'barranquillaShippingCost',
  'soledadShippingCost',
  'instagramHandle',
  'contactEmail',
  'cityOrigin',
  'immediateDeliveryEta',
  'onDemandDeliveryEta',
  'mixedOrderDeliveryNote',
  'heroKicker',
  'heroTitle',
  'heroSubtitle',
  'heroBadgeText',
  'heroImageUrl',
  'heroButtonText',
  'catalogUpdatedAt',
  'catalogVersion',
] as const;

export const STORE_SETTINGS_LIMITS = {
  brandName: 100,
  whatsappNumber: 30,
  freeShippingThresholdMax: 100_000_000,
  shippingCostMax: 10_000_000,
  instagramHandle: 100,
  contactEmail: 100,
  cityOrigin: 100,
  immediateDeliveryEta: 240,
  onDemandDeliveryEta: 240,
  mixedOrderDeliveryNote: 500,
  heroKicker: 160,
  heroTitle: 240,
  heroSubtitle: 600,
  heroBadgeText: 160,
  heroImageUrl: 300_000,
  heroButtonText: 100,
  catalogUpdatedAt: 64,
} as const;

function clampStringSetting(value: unknown, fallback: string, maxLen: number): string {
  const str = typeof value === 'string' ? value : value == null ? fallback : String(value);
  return str.length > maxLen ? str.slice(0, maxLen) : str;
}

function clampOptionalStringSetting(value: unknown, maxLen: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  return value.length > maxLen ? value.slice(0, maxLen) : value;
}

function clampNumericSetting(value: unknown, fallback: number, maxVal: number): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(maxVal, Math.max(0, parsed));
}

export function normalizeStoreSettings(raw?: Partial<StoreSettings>): StoreSettings {
  const source = (raw && typeof raw === 'object' ? raw : {}) as Partial<StoreSettings>;

  const baseStandard = clampNumericSetting(
    source.standardShippingCost ?? DEFAULT_SETTINGS.standardShippingCost,
    DEFAULT_SETTINGS.standardShippingCost,
    STORE_SETTINGS_LIMITS.shippingCostMax
  );
  const bqCost =
    source.barranquillaShippingCost !== undefined
      ? clampNumericSetting(
          source.barranquillaShippingCost,
          baseStandard,
          STORE_SETTINGS_LIMITS.shippingCostMax
        )
      : baseStandard;
  const solCost =
    source.soledadShippingCost !== undefined
      ? clampNumericSetting(
          source.soledadShippingCost,
          baseStandard,
          STORE_SETTINGS_LIMITS.shippingCostMax
        )
      : baseStandard;
  const safeFreeThreshold = clampNumericSetting(
    source.freeShippingThreshold ?? DEFAULT_SETTINGS.freeShippingThreshold,
    DEFAULT_SETTINGS.freeShippingThreshold,
    STORE_SETTINGS_LIMITS.freeShippingThresholdMax
  );

  const normalized: StoreSettings = {
    brandName: clampStringSetting(
      source.brandName ?? DEFAULT_SETTINGS.brandName,
      DEFAULT_SETTINGS.brandName,
      STORE_SETTINGS_LIMITS.brandName
    ),
    whatsappNumber: clampStringSetting(
      source.whatsappNumber ?? DEFAULT_SETTINGS.whatsappNumber,
      DEFAULT_SETTINGS.whatsappNumber,
      STORE_SETTINGS_LIMITS.whatsappNumber
    ),
    freeShippingThreshold: safeFreeThreshold,
    standardShippingCost: bqCost,
    barranquillaShippingCost: bqCost,
    soledadShippingCost: solCost,
    instagramHandle: clampStringSetting(
      source.instagramHandle ?? DEFAULT_SETTINGS.instagramHandle,
      DEFAULT_SETTINGS.instagramHandle,
      STORE_SETTINGS_LIMITS.instagramHandle
    ),
    contactEmail: clampStringSetting(
      source.contactEmail ?? DEFAULT_SETTINGS.contactEmail,
      DEFAULT_SETTINGS.contactEmail,
      STORE_SETTINGS_LIMITS.contactEmail
    ),
    cityOrigin: clampStringSetting(
      source.cityOrigin ?? DEFAULT_SETTINGS.cityOrigin,
      DEFAULT_SETTINGS.cityOrigin,
      STORE_SETTINGS_LIMITS.cityOrigin
    ),
    heroKicker: clampStringSetting(
      source.heroKicker ?? DEFAULT_HERO_SETTINGS.heroKicker,
      DEFAULT_HERO_SETTINGS.heroKicker,
      STORE_SETTINGS_LIMITS.heroKicker
    ),
    heroTitle: clampStringSetting(
      source.heroTitle ?? DEFAULT_HERO_SETTINGS.heroTitle,
      DEFAULT_HERO_SETTINGS.heroTitle,
      STORE_SETTINGS_LIMITS.heroTitle
    ),
    heroSubtitle: clampStringSetting(
      source.heroSubtitle ?? DEFAULT_HERO_SETTINGS.heroSubtitle,
      DEFAULT_HERO_SETTINGS.heroSubtitle,
      STORE_SETTINGS_LIMITS.heroSubtitle
    ),
    heroBadgeText: clampStringSetting(
      source.heroBadgeText ?? DEFAULT_HERO_SETTINGS.heroBadgeText,
      DEFAULT_HERO_SETTINGS.heroBadgeText,
      STORE_SETTINGS_LIMITS.heroBadgeText
    ),
    heroImageUrl:
      typeof source.heroImageUrl === 'string'
        ? source.heroImageUrl
        : DEFAULT_HERO_SETTINGS.heroImageUrl,
    heroButtonText: clampStringSetting(
      source.heroButtonText ?? DEFAULT_HERO_SETTINGS.heroButtonText,
      DEFAULT_HERO_SETTINGS.heroButtonText,
      STORE_SETTINGS_LIMITS.heroButtonText
    ),
  };

  const immediateDeliveryEta = clampOptionalStringSetting(
    source.immediateDeliveryEta,
    STORE_SETTINGS_LIMITS.immediateDeliveryEta
  );
  if (immediateDeliveryEta !== undefined) {
    normalized.immediateDeliveryEta = immediateDeliveryEta;
  }
  const onDemandDeliveryEta = clampOptionalStringSetting(
    source.onDemandDeliveryEta,
    STORE_SETTINGS_LIMITS.onDemandDeliveryEta
  );
  if (onDemandDeliveryEta !== undefined) {
    normalized.onDemandDeliveryEta = onDemandDeliveryEta;
  }
  const mixedOrderDeliveryNote = clampOptionalStringSetting(
    source.mixedOrderDeliveryNote,
    STORE_SETTINGS_LIMITS.mixedOrderDeliveryNote
  );
  if (mixedOrderDeliveryNote !== undefined) {
    normalized.mixedOrderDeliveryNote = mixedOrderDeliveryNote;
  }

  return normalized;
}

/**
 * Builds the exact Firestore write payload for `settings/store`, strictly adhering to
 * `isValidStoreSettings(data)` in `firestore.rules` (allowlist, types, numeric bounds,
 * and string length caps). Never emits `id` or unknown properties.
 */
export function buildFirestoreStoreSettingsPayload(
  raw: Partial<StoreSettings>,
  sentinel?: { catalogVersion: number; catalogUpdatedAt: string }
): Record<string, string | number> {
  const clean = normalizeStoreSettings(raw);
  const heroImageUrl = typeof clean.heroImageUrl === 'string' ? clean.heroImageUrl : '';
  if (heroImageUrl.length > STORE_SETTINGS_LIMITS.heroImageUrl) {
    throw new Error(
      `La imagen de la portada supera el límite permitido por Firebase (${Math.round(heroImageUrl.length / 1024)} KB > ${Math.round(STORE_SETTINGS_LIMITS.heroImageUrl / 1024)} KB). Sube una imagen más liviana o usa Cloudinary e inténtalo de nuevo.`
    );
  }

  const payload: Record<string, string | number> = {
    brandName: clean.brandName,
    whatsappNumber: clean.whatsappNumber.trim().slice(0, STORE_SETTINGS_LIMITS.whatsappNumber),
    freeShippingThreshold: clean.freeShippingThreshold,
    standardShippingCost: clean.standardShippingCost,
    barranquillaShippingCost: clean.barranquillaShippingCost,
    soledadShippingCost: clean.soledadShippingCost,
    instagramHandle: clean.instagramHandle.trim().slice(0, STORE_SETTINGS_LIMITS.instagramHandle),
    contactEmail: clean.contactEmail.trim().slice(0, STORE_SETTINGS_LIMITS.contactEmail),
    cityOrigin: clean.cityOrigin.trim().slice(0, STORE_SETTINGS_LIMITS.cityOrigin),
    heroKicker: (clean.heroKicker ?? '').slice(0, STORE_SETTINGS_LIMITS.heroKicker),
    heroTitle: (clean.heroTitle ?? '').slice(0, STORE_SETTINGS_LIMITS.heroTitle),
    heroSubtitle: (clean.heroSubtitle ?? '').slice(0, STORE_SETTINGS_LIMITS.heroSubtitle),
    heroBadgeText: (clean.heroBadgeText ?? '').slice(0, STORE_SETTINGS_LIMITS.heroBadgeText),
    heroImageUrl,
    heroButtonText: (clean.heroButtonText ?? '').slice(0, STORE_SETTINGS_LIMITS.heroButtonText),
  };

  if (typeof clean.immediateDeliveryEta === 'string') {
    payload.immediateDeliveryEta = clean.immediateDeliveryEta.slice(
      0,
      STORE_SETTINGS_LIMITS.immediateDeliveryEta
    );
  }
  if (typeof clean.onDemandDeliveryEta === 'string') {
    payload.onDemandDeliveryEta = clean.onDemandDeliveryEta.slice(
      0,
      STORE_SETTINGS_LIMITS.onDemandDeliveryEta
    );
  }
  if (typeof clean.mixedOrderDeliveryNote === 'string') {
    payload.mixedOrderDeliveryNote = clean.mixedOrderDeliveryNote.slice(
      0,
      STORE_SETTINGS_LIMITS.mixedOrderDeliveryNote
    );
  }

  if (sentinel) {
    payload.catalogVersion = Math.max(0, Number(sentinel.catalogVersion) || 0);
    payload.catalogUpdatedAt = String(sentinel.catalogUpdatedAt || '').slice(
      0,
      STORE_SETTINGS_LIMITS.catalogUpdatedAt
    );
  }

  return payload;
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

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object') return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * Recursively strips `undefined` properties ONLY from arrays and plain objects before writing to
 * Firestore, preserving Firebase SDK special types (`FieldValue` such as `serverTimestamp()`,
 * `deleteField()`, `increment()`, `Timestamp`, `Date`, `GeoPoint`, `DocumentReference`, etc.).
 */
export function sanitizeForFirestore<T>(value: T): T {
  if (Array.isArray(value)) {
    return value
      .filter((item) => item !== undefined)
      .map((item) => sanitizeForFirestore(item)) as unknown as T;
  }
  if (isPlainObject(value)) {
    const cleaned: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      if (v !== undefined) {
        cleaned[k] = sanitizeForFirestore(v);
      }
    }
    return cleaned as T;
  }
  return value;
}

/**
 * Compact integrity-only projection of an Order sent to `/api/verify-orders`
 * (omits large image URLs and non-signed metadata to minimize payload size and Vercel transfer).
 */
function compactOrderForIntegrityPayload(order: Order): Record<string, unknown> {
  const customer = order.customer || ({} as Order['customer']);
  const items = Array.isArray(order.items) ? order.items : [];
  return {
    id: String(order.id || '').trim(),
    subtotal: Number.isFinite(Number(order.subtotal)) ? Math.round(Number(order.subtotal)) : 0,
    shippingCost: Number.isFinite(Number(order.shippingCost))
      ? Math.round(Number(order.shippingCost))
      : 0,
    total: Number.isFinite(Number(order.total)) ? Math.round(Number(order.total)) : 0,
    verificationStatus: order.verificationStatus || '',
    integrityTag: String(order.integrityTag || '').trim(),
    customer: {
      fullName: String(customer.fullName || '').trim(),
      phone: String(customer.phone || '').trim(),
      department: String(customer.department || '').trim(),
      city: String(customer.city || '').trim(),
      address: String(customer.address || '').trim(),
      neighborhood: String(customer.neighborhood || '').trim(),
    },
    items: items.map((it) => ({
      productId: String(it?.productId || '').trim(),
      variantType: String(it?.variantType || 'tono').trim(),
      quantity: Number.isFinite(Number(it?.quantity)) ? Math.round(Number(it?.quantity)) : 0,
      price: Number.isFinite(Number(it?.price)) ? Math.round(Number(it?.price)) : 0,
      fulfillmentType: String(it?.fulfillmentType || 'stock').trim(),
      ...(it?.selectedShade
        ? {
            selectedShade: {
              id: String(it.selectedShade.id || '').trim(),
              name: String(it.selectedShade.name || '').trim(),
            },
          }
        : {}),
    })),
  };
}

function buildOrderIntegrityFingerprint(order: Order): string {
  return JSON.stringify(compactOrderForIntegrityPayload(order));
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
  stale?: boolean;
  source?: string;
  version?: number;
  checksum?: string;
  fetchedAt?: number;
  generatedAt?: string;
  products?: Product[];
  brands?: Brand[];
  categories?: CategoryItem[];
  settings?: Partial<StoreSettings> | null;
}

function isExplicitDevEnvironment(): boolean {
  if (typeof window !== 'undefined') {
    const host = window.location?.hostname || '';
    return host === 'localhost' || host === '127.0.0.1' || host === '0.0.0.0';
  }
  try {
    const metaEnv = (import.meta as unknown as { env?: { DEV?: boolean; MODE?: string } })?.env;
    return metaEnv?.DEV === true || metaEnv?.MODE === 'development';
  } catch {
    return false;
  }
}

function extractMillisFromTimestampLike(value: unknown): number {
  if (!value) return 0;
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) return value;
  if (typeof value === 'string') {
    const ms = Date.parse(value.trim());
    return Number.isFinite(ms) && ms > 0 ? ms : 0;
  }
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.getTime();
  }
  if (typeof value === 'object') {
    const obj = value as {
      toMillis?: () => number;
      toDate?: () => Date;
      seconds?: number;
      nanoseconds?: number;
    };
    if (typeof obj.toMillis === 'function') {
      try {
        const ms = obj.toMillis();
        if (typeof ms === 'number' && Number.isFinite(ms) && ms > 0) return ms;
      } catch {
        // Ignored
      }
    }
    if (typeof obj.toDate === 'function') {
      try {
        const d = obj.toDate();
        if (d instanceof Date && !Number.isNaN(d.getTime())) return d.getTime();
      } catch {
        // Ignored
      }
    }
    if (typeof obj.seconds === 'number' && Number.isFinite(obj.seconds)) {
      return obj.seconds * 1000 + Math.floor((obj.nanoseconds || 0) / 1e6);
    }
  }
  return 0;
}

function extractIsoFromTimestampLike(value: unknown): string {
  const ms = extractMillisFromTimestampLike(value);
  return ms > 0 ? new Date(ms).toISOString() : '';
}

function isPermissionDeniedError(err: unknown): boolean {
  const code = String((err as { code?: string })?.code || '').toLowerCase();
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err || '').toLowerCase();
  return (
    code === 'permission-denied' ||
    msg.includes('missing or insufficient permissions') ||
    msg.includes('permission-denied')
  );
}

function classifyAdminOrdersError(err: unknown): {
  kind: OrdersSyncErrorKind;
  message: string;
  rawCode: string;
} {
  const rawCode = String((err as { code?: string })?.code || '').toLowerCase();
  const rawMsg = err instanceof Error ? err.message : String(err || '');
  const lowerMsg = rawMsg.toLowerCase();

  if (
    rawCode === 'resource-exhausted' ||
    lowerMsg.includes('resource-exhausted') ||
    lowerMsg.includes('resource_exhausted') ||
    lowerMsg.includes('quota')
  ) {
    return {
      kind: 'quota',
      rawCode: rawCode || 'resource-exhausted',
      message:
        'Cuota temporal de lecturas de Firebase agotada. Se conserva la última información válida sin perder datos.',
    };
  }
  if (
    rawCode === 'permission-denied' ||
    rawCode === 'unauthenticated' ||
    lowerMsg.includes('permission') ||
    lowerMsg.includes('insufficient permissions')
  ) {
    return {
      kind: 'permission',
      rawCode: rawCode || 'permission-denied',
      message:
        'Permisos insuficientes o sesión expirada para consultar facturas. Inicia sesión nuevamente.',
    };
  }
  if (
    rawCode === 'unavailable' ||
    rawCode === 'deadline-exceeded' ||
    lowerMsg.includes('offline') ||
    lowerMsg.includes('network') ||
    lowerMsg.includes('failed to fetch') ||
    lowerMsg.includes('timeout')
  ) {
    return {
      kind: 'network',
      rawCode: rawCode || 'unavailable',
      message:
        'No se pudo conectar con Firebase en este momento. Verifica tu conexión e inténtalo de nuevo.',
    };
  }
  return {
    kind: 'unknown',
    rawCode: rawCode || 'unknown',
    message: rawMsg || 'Error al sincronizar facturas desde Firebase.',
  };
}

export class StoreService {
  private cachedProducts: Product[] = [];
  private cachedBrands: Brand[] = [];
  private hasLoadedBrands = false;
  private cachedCategories: CategoryItem[] = [];
  private hasFirestoreCategories = false;
  // Admin-only private inventory map — kept strictly in memory for authenticated admin sessions
  private cachedInventory: Record<string, ProductInventoryRecord> = {};
  // Strictly server-confirmed orders (NEVER mixed with unsynced local pending orders!)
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
  private lastOrdersDeletedCount = 0;
  private lastOrdersSyncMode: 'none' | 'full' | 'incremental' = 'none';
  private ordersLoadStatus: OrdersLoadStatus = 'idle';
  private ordersErrorMessage: string | undefined = undefined;
  private ordersErrorKind: OrdersSyncErrorKind | undefined = undefined;
  private ordersTruncated = false;
  private ordersWatermarkIso = '';
  private ordersServerWatermarkMs = 0;
  private ordersHasLegacyWithoutServerTs = false;
  private ordersServerCount = -1;
  private ordersHasLegacyWithoutUpdatedAt = false;
  private hasLoadedOrdersInSession = false;
  private ordersSyncGeneration = 0;
  private activeAdminUid: string | null = null;
  private lastWrittenCatalogVersion = 0;
  private pendingCatalogRevalidateVersion = 0;
  private orderIntegrityMap: Record<string, OrderServerIntegrityCheck> = {};
  private orderIntegrityCache = new Map<
    string,
    { fingerprint: string; check: OrderServerIntegrityCheck }
  >();
  private lastTabSyncAt: Partial<Record<AdminTabKey, number>> = {};
  private adminSyncInflight: Promise<void> | null = null;
  private ordersSyncInflight: Promise<Order[]> | null = null;
  private tabSyncInflight: Partial<Record<AdminTabKey, Promise<void>>> = {};
  private pendingOrderFlushInflight: Promise<void> | null = null;
  private pendingFlushTimer: ReturnType<typeof setTimeout> | null = null;
  private catalogRevalidateTimer: ReturnType<typeof setTimeout> | null = null;
  private isInitialized = false;
  private readonly tabId = `tab-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

  constructor() {
    this.loadFromLocalStorage();
    this.initCatalogSync();
    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => {
        void this.flushPendingOrders();
      });
      window.addEventListener('pagehide', () => {
        if (this.catalogRevalidateTimer) {
          clearTimeout(this.catalogRevalidateTimer);
          this.catalogRevalidateTimer = null;
          void this.triggerServerCatalogRevalidation({ keepalive: true });
        }
      });
      if (typeof document !== 'undefined') {
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') {
            this.scheduleNextPendingOrderFlush();
            void this.flushPendingOrders();
          }
        });
      }
      window.addEventListener('storage', (ev) => {
        if (
          ev.key === PENDING_ORDERS_STORAGE_KEY ||
          ev.key === WRITE_COOLDOWN_STORAGE_KEY
        ) {
          this.scheduleNextPendingOrderFlush();
        }
      });
      this.scheduleNextPendingOrderFlush();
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
   * Builds a strictly monotonic catalogVersion sentinel written IMMEDIATELY inside every
   * admin catalog mutation so closing the tab right after saving NEVER loses invalidation.
   */
  private buildCatalogSentinelPatch(nowMs = Date.now()): {
    catalogVersion: number;
    catalogUpdatedAt: string;
  } {
    const version = Math.max(nowMs, this.lastWrittenCatalogVersion + 1);
    this.lastWrittenCatalogVersion = version;
    return {
      catalogVersion: version,
      catalogUpdatedAt: new Date(version).toISOString(),
    };
  }

  /**
   * Atomically commits admin catalog writes together with the `settings/store` catalogVersion
   * sentinel in a single Firestore batch (0 delay, tab-close resilient).
   * Falls back cleanly if older deployed rules reject `catalogVersion`/`catalogUpdatedAt`.
   */
  private async commitBatchWithCatalogSentinel(
    buildPrimaryOps: (
      batch: import('firebase/firestore').WriteBatch,
      sdk: Awaited<ReturnType<typeof getFirestoreSdk>>
    ) => void
  ): Promise<number> {
    const sdk = await getFirestoreSdk();
    const sentinel = this.buildCatalogSentinelPatch();

    try {
      const batch = sdk.writeBatch(sdk.db);
      buildPrimaryOps(batch, sdk);
      batch.set(sdk.doc(sdk.db, 'settings', 'store'), sentinel, { merge: true });
      await batch.commit();
    } catch (err) {
      if (!isPermissionDeniedError(err)) {
        throw err;
      }
      // Compatibility fallback ONLY when older deployed rules reject catalogVersion on settings/store
      const fallbackBatch = sdk.writeBatch(sdk.db);
      buildPrimaryOps(fallbackBatch, sdk);
      await fallbackBatch.commit();
      try {
        await sdk.setDoc(
          sdk.doc(sdk.db, 'settings', 'store'),
          { brandName: this.cachedSettings.brandName || 'DULZARA' },
          { merge: true }
        );
      } catch {
        // Non-fatal
      }
    }

    this.setStoredCatalogVersion(sentinel.catalogVersion);
    this.markLocalAdminWriteNow();
    this.pendingCatalogRevalidateVersion = sentinel.catalogVersion;
    return sentinel.catalogVersion;
  }

  /**
   * Writes the `settings/store` catalogVersion sentinel immediately for multi-chunk batch mutations.
   */
  private async bumpCatalogSentinelImmediate(): Promise<number> {
    const sentinel = this.buildCatalogSentinelPatch();
    try {
      const { db, doc, setDoc } = await getFirestoreSdk();
      await setDoc(doc(db, 'settings', 'store'), sentinel, { merge: true });
    } catch (err) {
      if (isPermissionDeniedError(err)) {
        try {
          const { db, doc, setDoc } = await getFirestoreSdk();
          await setDoc(
            doc(db, 'settings', 'store'),
            { brandName: this.cachedSettings.brandName || 'DULZARA' },
            { merge: true }
          );
        } catch {
          // Non-fatal
        }
      }
    }
    this.setStoredCatalogVersion(sentinel.catalogVersion);
    this.markLocalAdminWriteNow();
    this.pendingCatalogRevalidateVersion = sentinel.catalogVersion;
    return sentinel.catalogVersion;
  }

  /**
   * Coalesced serverless backup rebuild trigger (`/api/catalog-revalidate`).
   * Note: `settings/store.catalogVersion` is ALREADY persisted atomically during the write itself,
   * so this 8s debounce ONLY coalesces heavy serverless backup regeneration.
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
    const unrefFn = (this.catalogRevalidateTimer as unknown as { unref?: () => void })?.unref;
    if (typeof unrefFn === 'function') {
      unrefFn.call(this.catalogRevalidateTimer);
    }
  }

  private async triggerServerCatalogRevalidation(options?: { keepalive?: boolean }): Promise<void> {
    if (!authService.getCurrentUser()) return;
    const versionToReport = this.pendingCatalogRevalidateVersion || this.lastWrittenCatalogVersion || Date.now();

    try {
      const idToken = await authService.getIdToken();
      if (!idToken || typeof fetch !== 'function') return;
      await fetch('/api/catalog-revalidate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ trigger: 'admin_mutation', catalogVersion: versionToReport }),
        ...(options?.keepalive ? { keepalive: true } : {}),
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
      const nextUid = adminUser?.uid || null;
      if (!adminUser || (this.activeAdminUid && nextUid !== this.activeAdminUid)) {
        this.clearAdminPrivateData();
      }
      this.activeAdminUid = nextUid;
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

    // Never let a stale/emergency response overwrite an already-loaded valid local catalog
    if (
      data.stale === true &&
      !options?.allowOlderFallback &&
      this.cachedProducts.length > 0
    ) {
      this.hasLoadedBrands = true;
      this.notifyBrandListeners();
      return false;
    }

    // Integrity check: never let an older snapshot overwrite a newer local admin edit or newer catalog version
    const localAdminWriteAt = this.getLocalAdminWriteAt();
    const payloadTimestamp =
      typeof data.version === 'number' && data.version > 0
        ? data.version
        : data.generatedAt
        ? new Date(data.generatedAt).getTime() || 0
        : typeof data.fetchedAt === 'number' && data.fetchedAt > 0
        ? data.fetchedAt
        : 0;
    if (
      localAdminWriteAt > 0 &&
      payloadTimestamp > 0 &&
      payloadTimestamp < localAdminWriteAt &&
      this.cachedProducts.length > 0
    ) {
      this.hasLoadedBrands = true;
      this.notifyBrandListeners();
      return false;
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
      return false;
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
    if (incomingVersion > 0 && data.stale !== true) {
      this.setStoredCatalogVersion(incomingVersion);
    }
    if (data.stale !== true) {
      this.markCatalogSyncedNow();
    }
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

  async syncPublicCatalog(options?: { forceNetwork?: boolean }): Promise<void> {
    if (this.lastAdminSyncAt > 0 && !options?.forceNetwork) return;

    // 0. Short 5-minute client freshness guard so rapid reloads reuse localStorage instantly
    const CLIENT_FAST_REUSE_TTL_MS = 5 * 60 * 1000;
    if (
      !options?.forceNetwork &&
      this.isLocalCatalogFresh(CLIENT_FAST_REUSE_TTL_MS) &&
      this.cachedProducts.length > 0 &&
      this.cachedBrands.length > 0
    ) {
      this.hasLoadedBrands = true;
      this.notifyBrandListeners();
      return;
    }

    // 1. Prefer CDN-cached /api/catalog (0 direct Firestore SDK reads per visitor)
    const cdnStatus = await this.fetchCatalogFromCdnApi();
    if (cdnStatus === 'loaded') return;

    // 2. Resilient static backup independent of Firestore AND Vercel serverless memory!
    // Works for brand-new cold shoppers with empty localStorage during a full Firebase outage.
    const backupLoaded = await this.fetchStaticCatalogBackup();
    if (backupLoaded) return;

    // 3. Emergency Base64-free bundled snapshot (lazy dynamic import).
    // ZERO direct browser Firestore SDK reads in public storefront traffic across all environments.
    await this.loadLazyCatalogSnapshotFallback();
  }

  /**
   * Cursor-paginated collection reader using `orderBy(documentId())` + `startAfter(lastDoc)`.
   * Paginates until ALL documents are fetched (with loop/identical-cursor guard and explicit
   * `complete`/`truncated` reporting so partial loads are NEVER silently presented as complete).
   */
  private async fetchAllCollectionPaginatedDetailed<T extends object>(
    collectionName: string,
    options?: { pageSize?: number; serverFirst?: boolean; maxPages?: number }
  ): Promise<{ items: T[]; complete: boolean; truncated: boolean; pagesFetched: number }> {
    const sdk = await getFirestoreSdk();
    const pageSize = Math.max(50, Math.min(500, options?.pageSize || 500));
    // High loop-safety ceiling (250,000 docs at 500/page) — never silently truncates at 10k or 12.5k!
    const maxPages = Math.max(1, options?.maxPages ?? 500);
    const serverFirst = Boolean(options?.serverFirst);

    const results: T[] = [];
    const seenIds = new Set<string>();
    let lastDocSnap:
      | import('firebase/firestore').QueryDocumentSnapshot<
          import('firebase/firestore').DocumentData
        >
      | null = null;
    let lastDocId = '';
    let reachedEnd = false;
    let cursorStalled = false;
    let pagesFetched = 0;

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
        // On serverFirst admin queries, propagate quota/permission/network errors instead of
        // silently returning stale/empty cache as if the server succeeded!
        snap = await sdk.getDocsFromServer(q);
      } else {
        snap = await sdk.getDocs(q);
      }

      pagesFetched += 1;

      if (snap.empty) {
        reachedEnd = true;
        break;
      }

      snap.forEach((docSnap) => {
        if (seenIds.has(docSnap.id)) return;
        seenIds.add(docSnap.id);
        const data = docSnap.data() as T & { id?: string };
        results.push({ ...data, id: data.id || docSnap.id } as T);
      });

      if (snap.docs.length < pageSize) {
        reachedEnd = true;
        break;
      }

      const tailSnap = snap.docs[snap.docs.length - 1];
      if (!tailSnap || tailSnap.id === lastDocId) {
        cursorStalled = true;
        break;
      }
      lastDocSnap = tailSnap;
      lastDocId = tailSnap.id;
    }

    const complete = reachedEnd && !cursorStalled;
    return {
      items: results,
      complete,
      truncated: !complete,
      pagesFetched,
    };
  }

  private async fetchAllCollectionPaginated<T extends object>(
    collectionName: string,
    options?: { pageSize?: number; serverFirst?: boolean; maxPages?: number }
  ): Promise<T[]> {
    const res = await this.fetchAllCollectionPaginatedDetailed<T>(collectionName, options);
    return res.items;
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

  private computeMaxOrderWatermark(
    list: Order[],
    extraIsoCandidates: string[] = [],
    extraServerMsCandidates: number[] = []
  ): {
    watermarkIso: string;
    serverWatermarkMs: number;
    hasLegacyWithoutServerTs: boolean;
    hasLegacyWithoutUpdatedAt: boolean;
  } {
    let maxIso = '';
    let maxServerMs = 0;
    let hasLegacyWithoutServerTs = false;
    let hasLegacy = false;
    // Clamp untrusted client updatedAt strings so a future-skewed device clock can never advance
    // the fallback watermark into the future and skip subsequent normal-clock updates.
    const maxSafeClientMs = Date.now() + 30_000;

    for (const order of list) {
      const serverMs = extractMillisFromTimestampLike(order.serverUpdatedAt);
      if (serverMs > 0) {
        if (serverMs > maxServerMs) maxServerMs = serverMs;
      } else {
        hasLegacyWithoutServerTs = true;
      }

      if (!order.updatedAt && serverMs === 0) {
        hasLegacy = true;
      }

      const serverIso = serverMs > 0 ? new Date(serverMs).toISOString() : '';
      const rawClientMs = extractMillisFromTimestampLike(order.updatedAt || order.createdAt);
      const clampedClientMs =
        rawClientMs > 0 ? Math.min(rawClientMs, maxSafeClientMs) : 0;
      const clampedClientIso =
        clampedClientMs > 0 ? new Date(clampedClientMs).toISOString() : '';
      const candidate = serverIso > clampedClientIso ? serverIso : clampedClientIso;
      if (candidate && candidate > maxIso) {
        maxIso = candidate;
      }
    }
    for (const extraMs of extraServerMsCandidates) {
      if (Number.isFinite(extraMs) && extraMs > maxServerMs) {
        maxServerMs = extraMs;
      }
    }
    for (const extra of extraIsoCandidates) {
      const parsedMs = extractMillisFromTimestampLike(extra);
      if (parsedMs > 0) {
        const clampedIso = new Date(Math.min(parsedMs, maxSafeClientMs)).toISOString();
        if (clampedIso > maxIso) {
          maxIso = clampedIso;
        }
      }
    }
    return {
      watermarkIso: maxIso,
      serverWatermarkMs: maxServerMs,
      hasLegacyWithoutServerTs,
      hasLegacyWithoutUpdatedAt: hasLegacy,
    };
  }

  hasLoadedAdminOrders(): boolean {
    return this.hasLoadedOrdersInSession;
  }

  getPendingLocalOrders(): Order[] {
    return this.readPendingOrdersQueue();
  }

  getOrderIntegrityCheck(orderId: string): OrderServerIntegrityCheck | undefined {
    return this.orderIntegrityMap[orderId];
  }

  getOrderIntegrityMap(): Record<string, OrderServerIntegrityCheck> {
    return { ...this.orderIntegrityMap };
  }

  /**
   * Verifies loaded orders' canonical HMAC signatures strictly on the server (`/api/verify-orders`).
   * - Never truncates at 500: chunks into count-bounded (<=200) and byte-bounded (<=240 KiB) batches.
   * - Resolves unsigned/legacy orders locally (`pending_manual_review`, reason `missing_tag`) with 0 network calls.
   * - Reuses cached definitive verdicts ONLY when `fingerprint` matches current commercial data.
   * - Marks signed orders as `verification_unavailable` when remote verification fails, times out,
   *   or returns no valid verdict — never caching `verification_unavailable` so recovery is automatic.
   * - Discards stale responses if orders are hidden or admin session changes mid-flight.
   */
  async verifyLoadedOrdersIntegrity(
    ordersToCheck?: Order[],
    options?: { timeoutMs?: number }
  ): Promise<Record<string, OrderServerIntegrityCheck>> {
    const isFullCachePass = !ordersToCheck;
    const target = ordersToCheck || this.cachedOrders;
    if (target.length === 0) {
      return { ...this.orderIntegrityMap };
    }

    const admin = authService.getCurrentUser();
    if (!admin) return {};

    const startGen = this.ordersSyncGeneration;
    const startUid = admin.uid;
    const isStale = (): boolean =>
      startGen !== this.ordersSyncGeneration ||
      !authService.getCurrentUser() ||
      authService.getCurrentUser()?.uid !== startUid;

    const pendingToVerify: Array<{
      id: string;
      fingerprint: string;
      compactPayload: Record<string, unknown>;
    }> = [];
    const seenIds = new Set<string>();
    let changedLocally = false;

    for (const order of target) {
      const id = String(order?.id || '').trim();
      if (!id || seenIds.has(id)) continue;
      seenIds.add(id);

      const fingerprint = buildOrderIntegrityFingerprint(order);
      const rawTag = String(order.integrityTag || '').trim();
      const cached = this.orderIntegrityCache.get(id);

      // Invalidate any stale map/cache entry whose commercial fingerprint no longer matches
      if (cached && cached.fingerprint !== fingerprint) {
        this.orderIntegrityCache.delete(id);
        delete this.orderIntegrityMap[id];
        changedLocally = true;
      } else if (
        this.orderIntegrityMap[id]?.fingerprint &&
        this.orderIntegrityMap[id].fingerprint !== fingerprint
      ) {
        delete this.orderIntegrityMap[id];
        changedLocally = true;
      }

      if (!rawTag) {
        // Legacy or unsigned order: resolve locally without burning a Vercel function call
        const unsignedVerdict: OrderServerIntegrityCheck = {
          verified: false,
          status: 'pending_manual_review',
          reason: 'missing_tag',
          fingerprint,
        };
        this.orderIntegrityCache.set(id, { fingerprint, check: unsignedVerdict });
        if (
          this.orderIntegrityMap[id]?.status !== 'pending_manual_review' ||
          this.orderIntegrityMap[id]?.fingerprint !== fingerprint
        ) {
          this.orderIntegrityMap[id] = unsignedVerdict;
          changedLocally = true;
        }
        continue;
      }

      const validCached = this.orderIntegrityCache.get(id);
      if (
        validCached &&
        validCached.fingerprint === fingerprint &&
        (validCached.check.status === 'verified' || validCached.check.status === 'tampered')
      ) {
        if (this.orderIntegrityMap[id] !== validCached.check) {
          this.orderIntegrityMap[id] = validCached.check;
          changedLocally = true;
        }
        continue;
      }

      pendingToVerify.push({
        id,
        fingerprint,
        compactPayload: compactOrderForIntegrityPayload(order),
      });
    }

    // Prune deleted orders from integrity caches on full-list verification passes
    if (isFullCachePass) {
      for (const cachedId of Array.from(this.orderIntegrityCache.keys())) {
        if (!seenIds.has(cachedId)) {
          this.orderIntegrityCache.delete(cachedId);
          delete this.orderIntegrityMap[cachedId];
          changedLocally = true;
        }
      }
    }

    if (pendingToVerify.length === 0) {
      if (changedLocally && !isStale()) {
        this.notifyOrderListeners();
      }
      return { ...this.orderIntegrityMap };
    }

    const markUnavailable = (
      entries: typeof pendingToVerify,
      reason: string
    ) => {
      for (const entry of entries) {
        this.orderIntegrityCache.delete(entry.id);
        this.orderIntegrityMap[entry.id] = {
          verified: false,
          status: 'verification_unavailable',
          reason,
          fingerprint: entry.fingerprint,
        };
      }
    };

    if (typeof fetch !== 'function') {
      markUnavailable(pendingToVerify, 'fetch_unavailable');
      if (!isStale()) this.notifyOrderListeners();
      return isStale() ? {} : { ...this.orderIntegrityMap };
    }

    const token = await authService.getIdToken();
    if (isStale()) return {};
    if (!token) {
      markUnavailable(pendingToVerify, 'missing_admin_token');
      if (!isStale()) this.notifyOrderListeners();
      return isStale() ? {} : { ...this.orderIntegrityMap };
    }

    // Partition pending orders into batches bounded by BOTH item count AND UTF-8 payload byte size
    const MAX_BATCH_COUNT = 200;
    const MAX_BATCH_BYTES = 240_000;
    const batches: Array<typeof pendingToVerify> = [];
    let currentBatch: typeof pendingToVerify = [];
    let currentBytes = 32; // {"orders":[]}

    for (const entry of pendingToVerify) {
      const entryBytes = getUtf8ByteLength(JSON.stringify(entry.compactPayload)) + 2;
      if (
        currentBatch.length > 0 &&
        (currentBatch.length >= MAX_BATCH_COUNT || currentBytes + entryBytes > MAX_BATCH_BYTES)
      ) {
        batches.push(currentBatch);
        currentBatch = [];
        currentBytes = 32;
      }
      currentBatch.push(entry);
      currentBytes += entryBytes;
    }
    if (currentBatch.length > 0) {
      batches.push(currentBatch);
    }

    const timeoutMs = Math.max(50, options?.timeoutMs ?? 10_000);
    let anyServerUpdate = false;

    for (let batchIdx = 0; batchIdx < batches.length; batchIdx++) {
      const batch = batches[batchIdx];
      if (isStale()) return {};

      const controller = typeof AbortController === 'function' ? new AbortController() : null;
      const timer = setTimeout(() => {
        if (controller) controller.abort();
      }, timeoutMs);

      try {
        const res = await fetch('/api/verify-orders', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            orders: batch.map((b) => b.compactPayload),
          }),
          ...(controller ? { signal: controller.signal } : {}),
        });
        clearTimeout(timer);
        if (isStale()) return {};

        if (!res.ok) {
          const reason = `http_${res.status}`;
          markUnavailable(batch, reason);
          anyServerUpdate = true;
          // Stop remaining batches on auth failure or rate limit and mark them unavailable too
          if (res.status === 401 || res.status === 403 || res.status === 429) {
            for (let restIdx = batchIdx + 1; restIdx < batches.length; restIdx++) {
              markUnavailable(batches[restIdx], reason);
            }
            break;
          }
          continue;
        }

        let data: {
          ok?: boolean;
          secretConfigured?: boolean;
          results?: Record<string, Partial<OrderServerIntegrityCheck>>;
        } | null = null;
        try {
          data = (await res.json()) as {
            ok?: boolean;
            secretConfigured?: boolean;
            results?: Record<string, Partial<OrderServerIntegrityCheck>>;
          };
        } catch {
          data = null;
        }
        if (isStale()) return {};

        if (!data?.ok || !data.results || typeof data.results !== 'object') {
          markUnavailable(batch, 'invalid_verifier_response');
          anyServerUpdate = true;
          continue;
        }

        for (const entry of batch) {
          const rawVerdict = data.results[entry.id];
          if (!rawVerdict || typeof rawVerdict !== 'object') {
            markUnavailable([entry], 'missing_verdict');
            anyServerUpdate = true;
            continue;
          }

          if (rawVerdict.status === 'verified' && rawVerdict.verified === true) {
            const verdict: OrderServerIntegrityCheck = {
              verified: true,
              status: 'verified',
              reason: String(rawVerdict.reason || 'valid'),
              fingerprint: entry.fingerprint,
            };
            this.orderIntegrityMap[entry.id] = verdict;
            this.orderIntegrityCache.set(entry.id, {
              fingerprint: entry.fingerprint,
              check: verdict,
            });
            anyServerUpdate = true;
          } else if (rawVerdict.status === 'tampered') {
            const verdict: OrderServerIntegrityCheck = {
              verified: false,
              status: 'tampered',
              reason: String(rawVerdict.reason || 'invalid_signature'),
              fingerprint: entry.fingerprint,
            };
            this.orderIntegrityMap[entry.id] = verdict;
            this.orderIntegrityCache.set(entry.id, {
              fingerprint: entry.fingerprint,
              check: verdict,
            });
            anyServerUpdate = true;
          } else if (
            rawVerdict.reason === 'secret_not_configured' ||
            data.secretConfigured === false
          ) {
            // Signed order cannot be verified because ORDER_INTEGRITY_SECRET is unavailable on server
            markUnavailable([entry], 'secret_not_configured');
            anyServerUpdate = true;
          } else {
            // Signed order did not receive a valid verified/tampered verdict
            markUnavailable([entry], String(rawVerdict.reason || 'invalid_verdict'));
            anyServerUpdate = true;
          }
        }
      } catch (err) {
        clearTimeout(timer);
        if (isStale()) return {};
        const isAbort =
          err instanceof Error &&
          (err.name === 'AbortError' || err.message.toLowerCase().includes('abort'));
        const reason = isAbort ? 'verification_timeout' : 'network_error';
        for (let restIdx = batchIdx; restIdx < batches.length; restIdx++) {
          markUnavailable(batches[restIdx], reason);
        }
        anyServerUpdate = true;
        break;
      }
    }

    if ((changedLocally || anyServerUpdate) && !isStale()) {
      this.notifyOrderListeners();
    }
    return isStale() ? {} : { ...this.orderIntegrityMap };
  }

  getOrdersSyncMeta(): OrdersSyncMeta {
    return {
      status: this.ordersLoadStatus,
      hasLoaded: this.hasLoadedOrdersInSession,
      lastSyncAt: this.lastOrdersSyncAt,
      totalLoaded: this.cachedOrders.length,
      lastDeltaCount: this.lastOrdersDeltaCount,
      lastDeletedCount: this.lastOrdersDeletedCount,
      lastMode: this.lastOrdersSyncMode,
      truncated: this.ordersTruncated,
      pendingLocalCount: pendingOrderQueue.readEntries().length,
      errorMessage: this.ordersErrorMessage,
      errorKind: this.ordersErrorKind,
    };
  }

  /**
   * Clears loaded invoices from memory, invalidates any in-flight order request generation,
   * and returns to 0-read savings state.
   */
  hideAdminOrders(): void {
    this.ordersSyncGeneration += 1;
    this.ordersSyncInflight = null;
    this.cachedOrders = [];
    this.orderIntegrityMap = {};
    this.orderIntegrityCache.clear();
    this.hasLoadedOrdersInSession = false;
    this.ordersLoadStatus = 'idle';
    this.ordersErrorMessage = undefined;
    this.ordersErrorKind = undefined;
    this.ordersTruncated = false;
    this.lastOrdersSyncAt = 0;
    this.lastOrdersDeltaCount = 0;
    this.lastOrdersDeletedCount = 0;
    this.lastOrdersSyncMode = 'none';
    this.ordersWatermarkIso = '';
    this.ordersServerWatermarkMs = 0;
    this.ordersHasLegacyWithoutServerTs = false;
    this.ordersServerCount = -1;
    this.ordersHasLegacyWithoutUpdatedAt = false;
    this.notifyOrderListeners();
  }

  /**
   * Fetches deletion tombstones from `order_deletions` created since the incremental watermark.
   * Always queries authoritative `serverDeletedAt` (immune to clock skew!), and optionally
   * also merges legacy `deletedAt`-only tombstones when working with a mixed history.
   */
  private async fetchOrderDeletionTombstonesSince(options: {
    safeSinceServerMs: number;
    safeSinceIso: string;
    includeLegacyStringQuery: boolean;
  }): Promise<{
    supported: boolean;
    deletions: Array<{ orderId: string; deletedAt: string; serverDeletedMs: number }>;
  }> {
    const sdk = await getFirestoreSdk();
    const deletionsById = new Map<
      string,
      { orderId: string; deletedAt: string; serverDeletedMs: number }
    >();
    const PAGE_SIZE = 500;

    const runTombstoneQuery = async (
      fieldName: 'serverDeletedAt' | 'deletedAt',
      sinceBound: unknown
    ): Promise<void> => {
      let lastDocSnap:
        | import('firebase/firestore').QueryDocumentSnapshot<
            import('firebase/firestore').DocumentData
          >
        | null = null;
      let lastDocId = '';

      for (let page = 0; page < 500; page++) {
        const q: import('firebase/firestore').Query<
          import('firebase/firestore').DocumentData
        > = lastDocSnap
          ? sdk.query(
              sdk.collection(sdk.db, 'order_deletions'),
              sdk.where(fieldName, '>=', sinceBound),
              sdk.orderBy(fieldName, 'asc'),
              sdk.startAfter(lastDocSnap),
              sdk.limit(PAGE_SIZE)
            )
          : sdk.query(
              sdk.collection(sdk.db, 'order_deletions'),
              sdk.where(fieldName, '>=', sinceBound),
              sdk.orderBy(fieldName, 'asc'),
              sdk.limit(PAGE_SIZE)
            );

        const snap = await sdk.getDocsFromServer(q);
        if (snap.empty) break;

        snap.forEach((docSnap) => {
          const data = docSnap.data() as {
            orderId?: string;
            deletedAt?: string;
            serverDeletedAt?: unknown;
          };
          const orderId = String(data.orderId || docSnap.id || '').trim();
          if (!orderId) return;
          const serverDeletedMs = extractMillisFromTimestampLike(data.serverDeletedAt);
          const serverDelIso = serverDeletedMs > 0 ? new Date(serverDeletedMs).toISOString() : '';
          const deletedAt = serverDelIso || String(data.deletedAt || '');
          const prev = deletionsById.get(orderId);
          if (
            !prev ||
            serverDeletedMs > prev.serverDeletedMs ||
            (serverDeletedMs === prev.serverDeletedMs && deletedAt > prev.deletedAt)
          ) {
            deletionsById.set(orderId, { orderId, deletedAt, serverDeletedMs });
          }
        });

        if (snap.docs.length < PAGE_SIZE) break;
        const tail = snap.docs[snap.docs.length - 1];
        if (!tail || tail.id === lastDocId) break;
        lastDocSnap = tail;
        lastDocId = tail.id;
      }
    };

    try {
      const sinceServerBound = sdk.Timestamp
        ? sdk.Timestamp.fromMillis(options.safeSinceServerMs)
        : new Date(options.safeSinceServerMs);
      await runTombstoneQuery('serverDeletedAt', sinceServerBound);

      if (options.includeLegacyStringQuery && options.safeSinceIso) {
        await runTombstoneQuery('deletedAt', options.safeSinceIso);
      }

      return { supported: true, deletions: Array.from(deletionsById.values()) };
    } catch (err) {
      const classified = classifyAdminOrdersError(err);
      // Gracefully degrade ONLY when older deployed rules don't yet include /order_deletions
      if (classified.kind === 'permission') {
        return { supported: false, deletions: [] };
      }
      throw err;
    }
  }

  /**
   * On-demand paginated & incremental invoice loader invoked ONLY inside the Pedidos tab.
   * - First load (or `fullResync: true`): cursor-paginated full history until exhaustion (no 12.5k cap!).
   * - Subsequent clicks: ALWAYS uses authoritative `serverUpdatedAt` incremental query for modern
   *   documents (even in mixed legacy + modern histories!), immune to past/future device clock skew,
   *   plus targeted legacy `updatedAt` delta ONLY if legacy docs exist, plus `order_deletions`
   *   tombstones and `getCountFromServer` reconciliation.
   * - Monotonic `ordersSyncGeneration` + admin UID cancellation guarantees that calling
   *   `hideAdminOrders()`, logging out, or switching admin while a query is in flight cleanly
   *   discards the stale response and NEVER repopulates private state.
   */
  async loadAdminOrders(
    options: boolean | { forceRefresh?: boolean; fullResync?: boolean; skipCooldown?: boolean } = true
  ): Promise<Order[]> {
    const startAdmin = authService.getCurrentUser();
    if (!startAdmin || !authService.getRawFirebaseUser()) {
      return [];
    }

    const opts =
      typeof options === 'boolean'
        ? { forceRefresh: options, fullResync: false, skipCooldown: false }
        : options;
    const fullResync = Boolean(opts.fullResync);
    const skipCooldown = Boolean(opts.skipCooldown);

    // Anti-spam click cooldown (3s) — fullResync bypasses cooldown only if no inflight call
    const CLICK_COOLDOWN_MS = 3000;
    if (
      !fullResync &&
      !skipCooldown &&
      this.hasLoadedOrdersInSession &&
      this.ordersLoadStatus === 'loaded' &&
      this.lastOrdersSyncAt > 0 &&
      Date.now() - this.lastOrdersSyncAt < CLICK_COOLDOWN_MS
    ) {
      return this.cachedOrders;
    }

    if (this.ordersSyncInflight) {
      return this.ordersSyncInflight;
    }

    const requestGen = this.ordersSyncGeneration;
    const requestUid = startAdmin.uid;
    const isStaleRequest = (): boolean =>
      requestGen !== this.ordersSyncGeneration ||
      !authService.getCurrentUser() ||
      authService.getCurrentUser()?.uid !== requestUid;

    this.ordersLoadStatus = 'loading';
    this.ordersErrorMessage = undefined;
    this.ordersErrorKind = undefined;
    this.notifyOrderListeners();

    let currentPromise: Promise<Order[]> | null = null;
    currentPromise = (async () => {
      try {
        await this.flushPendingOrders();
        if (isStaleRequest()) return [];

        const sdk = await getFirestoreSdk();
        if (isStaleRequest()) return [];

        const canTryIncremental = !fullResync && this.hasLoadedOrdersInSession;

        if (canTryIncremental) {
          try {
            // 60s overlap window handles concurrent edits safely via ID dedup.
            // Authoritative server-timestamp cursor ALWAYS runs (even in mixed legacy+modern histories!):
            // if ordersServerWatermarkMs === 0 (100% legacy so far), bound = 1ms matches ONLY newly
            // stamped modern documents and skips all historical legacy documents (0 extra reads!).
            const safeSinceServerMs =
              this.ordersServerWatermarkMs > 0
                ? Math.max(1, this.ordersServerWatermarkMs - 60_000)
                : 1;
            const safeSinceServerVal = sdk.Timestamp
              ? sdk.Timestamp.fromMillis(safeSinceServerMs)
              : new Date(safeSinceServerMs);

            const hasLegacyDocs = this.ordersHasLegacyWithoutServerTs;
            const safeSinceIso = this.ordersWatermarkIso
              ? new Date(
                  Math.max(0, (new Date(this.ordersWatermarkIso).getTime() || 0) - 60_000)
                ).toISOString()
              : '';

            const PAGE_SIZE = 500;
            const runPaginatedDeltaQuery = async (
              fieldName: 'serverUpdatedAt' | 'updatedAt',
              bound: unknown
            ): Promise<{ items: Order[]; complete: boolean }> => {
              const items: Order[] = [];
              const seenIds = new Set<string>();
              let lastDocSnap:
                | import('firebase/firestore').QueryDocumentSnapshot<
                    import('firebase/firestore').DocumentData
                  >
                | null = null;
              let lastDocId = '';
              let complete = false;

              for (let page = 0; page < 500; page++) {
                const q: import('firebase/firestore').Query<
                  import('firebase/firestore').DocumentData
                > = lastDocSnap
                  ? sdk.query(
                      sdk.collection(sdk.db, 'orders'),
                      sdk.where(fieldName, '>=', bound),
                      sdk.orderBy(fieldName, 'asc'),
                      sdk.startAfter(lastDocSnap),
                      sdk.limit(PAGE_SIZE)
                    )
                  : sdk.query(
                      sdk.collection(sdk.db, 'orders'),
                      sdk.where(fieldName, '>=', bound),
                      sdk.orderBy(fieldName, 'asc'),
                      sdk.limit(PAGE_SIZE)
                    );

                const snap = await sdk.getDocsFromServer(q);
                if (isStaleRequest()) return { items: [], complete: false };

                if (snap.empty) {
                  complete = true;
                  break;
                }
                snap.forEach((docSnap) => {
                  if (seenIds.has(docSnap.id)) return;
                  seenIds.add(docSnap.id);
                  const data = docSnap.data() as Order;
                  items.push({ ...data, id: data.id || docSnap.id });
                });
                if (snap.docs.length < PAGE_SIZE) {
                  complete = true;
                  break;
                }
                const tail = snap.docs[snap.docs.length - 1];
                if (!tail || tail.id === lastDocId) break;
                lastDocSnap = tail;
                lastDocId = tail.id;
              }

              return { items, complete };
            };

            // 1a. Primary authoritative server-timestamp incremental query (ALWAYS active, immune to clock skew)
            const serverDelta = await runPaginatedDeltaQuery('serverUpdatedAt', safeSinceServerVal);
            if (isStaleRequest()) return [];
            if (!serverDelta.complete) {
              return await this.runFullPaginatedOrdersLoad(requestGen, requestUid);
            }

            // 1b. Secondary legacy string-timestamp delta ONLY when legacy orders without serverUpdatedAt exist
            const deltaById = new Map<string, Order>();
            for (const docItem of serverDelta.items) {
              deltaById.set(docItem.id, docItem);
            }

            if (hasLegacyDocs && safeSinceIso) {
              const legacyDelta = await runPaginatedDeltaQuery('updatedAt', safeSinceIso);
              if (isStaleRequest()) return [];
              if (!legacyDelta.complete) {
                return await this.runFullPaginatedOrdersLoad(requestGen, requestUid);
              }
              for (const docItem of legacyDelta.items) {
                if (!deltaById.has(docItem.id)) {
                  deltaById.set(docItem.id, docItem);
                }
              }
            }

            const deltaOrders = Array.from(deltaById.values());

            // 2. Fetch deletion tombstones since safeSince (handles A deleted + C created!)
            const tombstoneRes = await this.fetchOrderDeletionTombstonesSince({
              safeSinceServerMs,
              safeSinceIso,
              includeLegacyStringQuery: hasLegacyDocs && Boolean(safeSinceIso),
            });
            if (isStaleRequest()) return [];

            // 3. Merge server-only state cleanly (NEVER mix local pending orders into cachedOrders!)
            const mergedById = new Map<string, Order>();
            for (const existing of this.cachedOrders) {
              mergedById.set(existing.id, existing);
            }

            const deletionMap = new Map<string, { deletedAt: string; serverDeletedMs: number }>();
            let deletedCount = 0;
            for (const del of tombstoneRes.deletions) {
              deletionMap.set(del.orderId, {
                deletedAt: del.deletedAt,
                serverDeletedMs: del.serverDeletedMs,
              });
              if (mergedById.delete(del.orderId)) {
                deletedCount += 1;
              }
            }

            for (const fresh of deltaOrders) {
              const delInfo = deletionMap.get(fresh.id);
              if (!delInfo) {
                mergedById.set(fresh.id, fresh);
                continue;
              }
              const freshServerMs = extractMillisFromTimestampLike(fresh.serverUpdatedAt);
              if (freshServerMs > 0 && delInfo.serverDeletedMs > 0) {
                if (freshServerMs > delInfo.serverDeletedMs) {
                  mergedById.set(fresh.id, fresh);
                }
              } else {
                const freshStamp = String(fresh.updatedAt || fresh.createdAt || '');
                if (freshStamp && freshStamp > delInfo.deletedAt) {
                  mergedById.set(fresh.id, fresh);
                }
              }
            }

            // 4. Server count verification safety net:
            // Catches out-of-band deletions (e.g. manual Firebase Console delete without tombstone)
            // OR brand-new legacy docs created without serverUpdatedAt/updatedAt.
            let liveServerCount = mergedById.size;
            try {
              const countSnap = await sdk.getCountFromServer(sdk.collection(sdk.db, 'orders'));
              if (isStaleRequest()) return [];
              liveServerCount = countSnap.data().count;
            } catch (countErr) {
              const classifiedCountErr = classifyAdminOrdersError(countErr);
              if (classifiedCountErr.kind === 'quota' || classifiedCountErr.kind === 'network') {
                throw countErr;
              }
            }

            if (isStaleRequest()) return [];

            if (liveServerCount !== mergedById.size) {
              return await this.runFullPaginatedOrdersLoad(requestGen, requestUid);
            }

            const mergedList = this.sortOrdersNewestFirst(Array.from(mergedById.values()));
            const wm = this.computeMaxOrderWatermark(
              mergedList,
              tombstoneRes.deletions.map((d) => d.deletedAt),
              tombstoneRes.deletions.map((d) => d.serverDeletedMs).filter((ms) => ms > 0)
            );
            if (wm.watermarkIso && wm.watermarkIso > this.ordersWatermarkIso) {
              this.ordersWatermarkIso = wm.watermarkIso;
            }
            if (wm.serverWatermarkMs > this.ordersServerWatermarkMs) {
              this.ordersServerWatermarkMs = wm.serverWatermarkMs;
            }
            this.ordersHasLegacyWithoutServerTs = wm.hasLegacyWithoutServerTs;
            this.ordersHasLegacyWithoutUpdatedAt = wm.hasLegacyWithoutUpdatedAt;
            this.ordersServerCount = liveServerCount;
            this.cachedOrders = mergedList;
            this.hasLoadedOrdersInSession = true;
            this.ordersLoadStatus = 'loaded';
            this.ordersTruncated = false;
            this.ordersErrorMessage = undefined;
            this.ordersErrorKind = undefined;
            this.lastOrdersSyncAt = Date.now();
            this.lastOrdersDeltaCount = deltaOrders.length;
            this.lastOrdersDeletedCount = deletedCount;
            this.lastOrdersSyncMode = 'incremental';
            this.notifyOrderListeners();
            return mergedList;
          } catch (incErr) {
            if (isStaleRequest()) return [];
            const classified = classifyAdminOrdersError(incErr);
            // CRITICAL: NEVER turn a quota, network, or permission failure into a full-history download!
            // Only fall back to full paginated load for index/precondition errors.
            if (classified.rawCode !== 'failed-precondition') {
              throw incErr;
            }
          }
        }

        return await this.runFullPaginatedOrdersLoad(requestGen, requestUid);
      } catch (err) {
        if (isStaleRequest()) return [];
        const classified = classifyAdminOrdersError(err);
        console.warn('Admin orders sync failed:', classified.rawCode, err);
        this.ordersErrorMessage = classified.message;
        this.ordersErrorKind = classified.kind;
        // CRITICAL: Never falsely mark first-load failure as `hasLoaded = true` ("0 facturas")!
        if (this.hasLoadedOrdersInSession) {
          this.ordersLoadStatus = 'stale_error';
        } else {
          this.ordersLoadStatus = 'error';
          this.hasLoadedOrdersInSession = false;
        }
        this.notifyOrderListeners();
        return this.cachedOrders;
      } finally {
        if (this.ordersSyncInflight === currentPromise) {
          this.ordersSyncInflight = null;
        }
      }
    })();

    this.ordersSyncInflight = currentPromise;
    return currentPromise;
  }

  private async runFullPaginatedOrdersLoad(
    requestGen: number,
    requestUid: string
  ): Promise<Order[]> {
    const isStale = (): boolean =>
      requestGen !== this.ordersSyncGeneration ||
      !authService.getCurrentUser() ||
      authService.getCurrentUser()?.uid !== requestUid;

    const paginated = await this.fetchAllCollectionPaginatedDetailed<Order>('orders', {
      pageSize: 500,
      serverFirst: true,
    });
    if (isStale()) return [];

    const serverOrders = paginated.items;
    const uniqueOrders = this.sortOrdersNewestFirst(serverOrders);

    const wm = this.computeMaxOrderWatermark(uniqueOrders);
    this.ordersWatermarkIso = wm.watermarkIso;
    this.ordersServerWatermarkMs = wm.serverWatermarkMs;
    this.ordersHasLegacyWithoutServerTs = wm.hasLegacyWithoutServerTs;
    this.ordersHasLegacyWithoutUpdatedAt = wm.hasLegacyWithoutUpdatedAt;
    this.ordersServerCount = uniqueOrders.length;
    this.cachedOrders = uniqueOrders;
    this.hasLoadedOrdersInSession = true;
    this.ordersTruncated = paginated.truncated;
    this.ordersLoadStatus = paginated.truncated ? 'stale_error' : 'loaded';
    this.ordersErrorMessage = paginated.truncated
      ? `Se cargaron ${uniqueOrders.length} facturas, pero el límite de seguridad de paginación se alcanzó antes de completar el historial.`
      : undefined;
    this.ordersErrorKind = paginated.truncated ? 'unknown' : undefined;
    this.lastOrdersSyncAt = Date.now();
    this.lastOrdersDeltaCount = uniqueOrders.length;
    this.lastOrdersDeletedCount = 0;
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

    const TAB_COOLDOWN_MS = 3000;
    const lastAt = this.lastTabSyncAt[tab] || 0;
    if (!options?.fullResync && lastAt > 0 && Date.now() - lastAt < TAB_COOLDOWN_MS) {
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
        const now = Date.now();
        this.lastTabSyncAt[tab] = now;
        this.lastAdminSyncAt = now;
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
    this.ordersSyncGeneration += 1;
    this.ordersSyncInflight = null;
    this.adminSyncInflight = null;
    this.lastAdminSyncAt = 0;
    this.lastOrdersSyncAt = 0;
    this.lastOrdersDeltaCount = 0;
    this.lastOrdersDeletedCount = 0;
    this.lastOrdersSyncMode = 'none';
    this.ordersLoadStatus = 'idle';
    this.ordersErrorMessage = undefined;
    this.ordersErrorKind = undefined;
    this.ordersTruncated = false;
    this.ordersWatermarkIso = '';
    this.ordersServerWatermarkMs = 0;
    this.ordersHasLegacyWithoutServerTs = false;
    this.ordersServerCount = -1;
    this.ordersHasLegacyWithoutUpdatedAt = false;
    this.hasLoadedOrdersInSession = false;
    this.cachedInventory = {};
    this.cachedOrders = [];
    this.orderIntegrityMap = {};
    this.orderIntegrityCache.clear();
    this.lastTabSyncAt = {};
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

    const attachCode = (err: Error): Error => {
      if (code) {
        (err as Error & { code?: string }).code = code;
      }
      return err;
    };

    if (code === 'permission-denied') {
      if (!firebaseUser) {
        return attachCode(
          new Error(
            'Tu sesión de Firebase expiró o no está activa. Cierra sesión y vuelve a ingresar con tu correo y contraseña para guardar cambios.'
          )
        );
      }
      if (!firebaseUser.emailVerified) {
        return attachCode(
          new Error(
            'Tu correo aún no está verificado en Firebase. Cierra sesión, vuelve a ingresar y confirma el enlace de verificación enviado a tu correo.'
          )
        );
      }
      return attachCode(
        new Error(
          'Firebase rechazó el guardado por permisos o validación de datos. Verifica que tu sesión siga activa y que las imágenes no excedan el tamaño permitido.'
        )
      );
    }
    if (
      code === 'invalid-argument' ||
      rawMessage.toLowerCase().includes('maximum size') ||
      rawMessage.toLowerCase().includes('1,048,576')
    ) {
      return attachCode(
        new Error(
          'Los datos o la imagen superan el límite permitido por Firebase. Sube una imagen más liviana e inténtalo de nuevo.'
        )
      );
    }
    if (error instanceof Error && error.message) {
      return attachCode(error);
    }
    return attachCode(new Error(fallbackMessage));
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
      await this.commitBatchWithCatalogSentinel((batch, sdk) => {
        batch.set(sdk.doc(sdk.db, 'brands', id), newBrand);
      });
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

    // No-op write guard: avoid burning Firestore write units when nothing changed
    if (
      nextName === current.name &&
      nextLogo === current.logoUrl &&
      nextDesc === (current.description || '') &&
      nextSlug === current.slug
    ) {
      return current;
    }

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
      await this.commitBatchWithCatalogSentinel((batch, sdk) => {
        batch.set(sdk.doc(sdk.db, 'brands', id), updatedBrand);
      });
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
      const { db, doc, writeBatch, deleteField } = await getFirestoreSdk();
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
      await this.commitBatchWithCatalogSentinel((batch, sdk) => {
        batch.delete(sdk.doc(sdk.db, 'brands', id));
      });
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
      await this.bumpCatalogSentinelImmediate();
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
      await this.bumpCatalogSentinelImmediate();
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
      await this.commitBatchWithCatalogSentinel((batch, sdk) => {
        batch.set(sdk.doc(sdk.db, 'categories', id), newCategory);
      });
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

    // No-op write guard: avoid burning Firestore write units when nothing changed
    if (
      !nameChanged &&
      nextDesc === (current.description || '') &&
      nextImg === (current.imageUrl || '') &&
      nextSlug === current.slug
    ) {
      return current;
    }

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
      const { db, doc, writeBatch } = await getFirestoreSdk();
      await this.commitBatchWithCatalogSentinel((batch, sdk) => {
        batch.set(sdk.doc(sdk.db, 'categories', id), updatedCategory);
      });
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
        await this.bumpCatalogSentinelImmediate();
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
      const { db, doc, writeBatch, deleteField } = await getFirestoreSdk();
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
      await this.commitBatchWithCatalogSentinel((batch, sdk) => {
        batch.delete(sdk.doc(sdk.db, 'categories', id));
      });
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
      await this.commitBatchWithCatalogSentinel((batch, sdk) => {
        for (const cat of reordered) {
          batch.set(sdk.doc(sdk.db, 'categories', cat.id), sanitizeForFirestore(cat));
        }
      });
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
      await this.commitBatchWithCatalogSentinel((batch, sdk) => {
        batch.set(sdk.doc(sdk.db, 'categories', categoryId), updatedParent);
      });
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
      const { db, doc, writeBatch } = await getFirestoreSdk();
      await this.commitBatchWithCatalogSentinel((batch, sdk) => {
        batch.set(sdk.doc(sdk.db, 'categories', categoryId), updatedParent);
      });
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
        await this.bumpCatalogSentinelImmediate();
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
      const { db, doc, writeBatch, deleteField } = await getFirestoreSdk();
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
      await this.commitBatchWithCatalogSentinel((batch, sdk) => {
        batch.set(sdk.doc(sdk.db, 'categories', categoryId), updatedParent);
      });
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
      await this.commitBatchWithCatalogSentinel((batch, sdk) => {
        batch.set(sdk.doc(sdk.db, 'categories', categoryId), updatedParent);
      });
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
      await this.bumpCatalogSentinelImmediate();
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
      await this.bumpCatalogSentinelImmediate();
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
      await this.commitBatchWithCatalogSentinel((batch, sdk) => {
        batch.set(sdk.doc(sdk.db, 'product_inventory', productId), nextRecord);
        batch.set(
          sdk.doc(sdk.db, 'products', productId),
          sanitizeForFirestore({
            catalogAvailability: nextCatalogAvailability,
            stock: 0,
            updatedAt: now,
          }),
          { merge: true }
        );
      });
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
      await this.bumpCatalogSentinelImmediate();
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
      await this.commitBatchWithCatalogSentinel((batch, sdk) => {
        batch.set(sdk.doc(sdk.db, 'products', id), newProduct);
        batch.set(sdk.doc(sdk.db, 'product_inventory', id), invRecord);
      });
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
      if (productChanged) {
        await this.commitBatchWithCatalogSentinel((batch, sdk) => {
          batch.set(sdk.doc(sdk.db, 'products', id), updated);
          if (nextInvRecord && inventoryChanged) {
            batch.set(sdk.doc(sdk.db, 'product_inventory', id), nextInvRecord);
          }
        });
      } else if (nextInvRecord && inventoryChanged) {
        const { db, doc, setDoc } = await getFirestoreSdk();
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
      await this.commitBatchWithCatalogSentinel((batch, sdk) => {
        batch.delete(sdk.doc(sdk.db, 'products', id));
        batch.delete(sdk.doc(sdk.db, 'product_inventory', id));
      });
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
    const rawDiscount = Math.max(
      0,
      Math.min(exactSubtotal, Math.round(Number(rawOrder.discount) || 0))
    );
    const rawCouponCode =
      typeof rawOrder.couponCode === 'string' && /^[A-Z0-9-]{3,32}$/.test(rawOrder.couponCode.trim().toUpperCase())
        ? rawOrder.couponCode.trim().toUpperCase()
        : undefined;
    const hasCouponOrDiscount = Boolean(rawCouponCode) || rawDiscount > 0;
    const total = exactSubtotal - rawDiscount + shippingCost;
    if (!Number.isFinite(total) || total < 0 || total > 1000000000) {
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
      ...(hasCouponOrDiscount ? { ...(rawCouponCode ? { couponCode: rawCouponCode } : {}), discount: rawDiscount } : {}),
      shippingCost,
      total,
      status: 'pendiente',
      stockDeducted: false,
      ...(statusNotes ? { statusNotes } : {}),
      whatsappSent: false,
      createdAt,
      updatedAt,
      ...(rawOrder.attribution ? { attribution: rawOrder.attribution } : {}),
    };
  }

  /**
   * Synchronous instant order preparation (<2ms, 0 network waits, 0 Firestore reads).
   * Guarantees WhatsApp opens immediately inside the shopper's tap/click gesture
   * even if Firebase is slow, exhausted, or completely offline.
   */
  prepareOrderInstant(
    customer: CustomerInfo,
    rawCartItems: RawCheckoutItem[],
    options?: { coupon?: AppliedCoupon | null; attribution?: OrderAttribution | null }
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

    const activeCoupon = options?.coupon || null;
    const pricing = computeOrderPricing({
      subtotal: calculatedSubtotal,
      city: sanitizedCustomer.city,
      settings: liveSettings,
      coupon: activeCoupon,
    });
    const shippingCost = pricing.shippingCost;
    const finalTotal = pricing.total;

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
      ...(pricing.couponApplied && activeCoupon
        ? { couponCode: activeCoupon.code, discount: pricing.discount }
        : {}),
      shippingCost,
      total: finalTotal,
      status: 'pendiente',
      stockDeducted: false,
      statusNotes: 'Pedido generado por tienda web Dulzara. Pendiente por confirmación de pago/envío.',
      whatsappSent: false,
      createdAt: now,
      updatedAt: now,
      ...(options?.attribution ? { attribution: options.attribution } : {}),
    });

    const normalized = this.normalizeOrderForPersistence(newOrder) || newOrder;

    // Immediately keep in local pending queue BEFORE background dispatch so immediate tab closure
    // or crash never loses the order record! Removed immediately once server confirms persistence.
    // NOTE: Never mix unsynced local pending orders into `this.cachedOrders` (server KPIs stay pure!).
    pendingOrderQueue.enqueue(normalized, rawCartItems);
    this.scheduleNextPendingOrderFlush();
    this.notifyOrderListeners();

    return normalized;
  }

  /**
   * Schedules a single timer ONLY when retryable unsynced orders exist in the queue.
   * Guarantees ZERO periodic background polling when the queue is empty!
   */
  scheduleNextPendingOrderFlush(): void {
    if (this.pendingFlushTimer) {
      clearTimeout(this.pendingFlushTimer);
      this.pendingFlushTimer = null;
    }
    const nextDueAt = pendingOrderQueue.getNextDueTimestamp();
    if (nextDueAt === null) {
      return;
    }
    const delayMs = Math.max(250, Math.min(nextDueAt - Date.now(), 60 * 60 * 1000));
    this.pendingFlushTimer = setTimeout(() => {
      this.pendingFlushTimer = null;
      void this.flushPendingOrders();
    }, delayMs);
    // Allow Node.js test scripts to exit cleanly without waiting for long backoff timers
    const unrefFn = (this.pendingFlushTimer as unknown as { unref?: () => void })?.unref;
    if (typeof unrefFn === 'function') {
      unrefFn.call(this.pendingFlushTimer);
    }
  }

  /**
   * Sends an order via `/api/orders` (using `keepalive: true` based on REAL UTF-8 byte length < 60 KiB)
   * and falls back to lazy Firestore `setDoc` ONLY in explicit local dev when `/api/orders` returns 404.
   * Never blocks or throws to the customer UI.
   */
  async submitOrderInBackground(
    order: Order,
    rawCartItems: RawCheckoutItem[],
    honeypot = '',
    options?: { isRetry?: boolean; ignoreCooldown?: boolean }
  ): Promise<SubmitOrderBackgroundResult> {
    const normalized = this.normalizeOrderForPersistence(order);
    if (!normalized) {
      pendingOrderQueue.enqueue(order, rawCartItems, {
        kind: 'permanent',
        code: 'invalid-argument',
        message: 'Order payload failed local normalization.',
      });
      return { synced: false, errorKind: 'permanent' };
    }

    const remoteBackupKnownConfigured =
      safeLocalStorage.getItem('dulzara_remote_backup_configured') === '1';
    const isRetry = Boolean(options?.isRetry);
    const ignoreCooldown = Boolean(options?.ignoreCooldown);

    // If global write-quota cooldown is active:
    // - On automatic retries: ALWAYS skip network calls (0 retry spam!).
    // - On initial checkout: skip network call unless server previously indicated an independent
    //   remote backup webhook is configured (so remote backup is never blocked by Firestore quota!).
    if (
      !ignoreCooldown &&
      pendingOrderQueue.isWriteQuotaCooldownActive() &&
      (isRetry || !remoteBackupKnownConfigured)
    ) {
      pendingOrderQueue.enqueue(normalized, rawCartItems, {
        kind: 'quota',
        code: 'quota-cooldown',
        message: 'En espera por enfriamiento de cuota de escritura.',
      });
      this.scheduleNextPendingOrderFlush();
      return { synced: false, errorKind: 'quota' };
    }

    // 1. Primary path: server-validated `/api/orders` with UTF-8 byte-checked `keepalive: true`
    if (typeof fetch === 'function') {
      try {
        const bodyJson = JSON.stringify({
          orderId: normalized.id,
          customer: normalized.customer,
          items: rawCartItems,
          createdAt: normalized.createdAt,
          clientQuotedSubtotal: normalized.subtotal,
          clientQuotedTotal: normalized.total,
          ...(normalized.couponCode ? { couponCode: normalized.couponCode } : {}),
          ...(normalized.attribution ? { attribution: normalized.attribution } : {}),
          _hp: honeypot,
        });
        // Fetch `keepalive` enforces a strict 64 KiB UTF-8 byte limit (NOT UTF-16 `.length`)
        const useKeepalive = getUtf8ByteLength(bodyJson) < 60_000;
        const res = await fetch('/api/orders', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: bodyJson,
          ...(useKeepalive ? { keepalive: true } : {}),
        });

        const contentType = res.headers.get('content-type') || '';
        const isJson = contentType.includes('application/json');
        let parsedPayload:
          | (ServerOrderApiResponseLike & {
              remoteBackupConfigured?: boolean;
              serverDiscount?: number;
              couponCode?: string;
            })
          | null = null;
        if (isJson) {
          try {
            parsedPayload = (await res.json()) as ServerOrderApiResponseLike & {
              remoteBackupConfigured?: boolean;
              serverDiscount?: number;
              couponCode?: string;
            };
          } catch {
            parsedPayload = null;
          }
        }

        if (parsedPayload?.remoteBackupSent || parsedPayload?.remoteBackupConfigured) {
          safeLocalStorage.setItem('dulzara_remote_backup_configured', '1');
        }

        if (res.ok && parsedPayload) {
          if (parsedPayload.persisted || parsedPayload.deduplicated) {
            pendingOrderQueue.remove(normalized.id);
            this.scheduleNextPendingOrderFlush();
            if (parsedPayload.order && this.hasLoadedOrdersInSession) {
              this.cachedOrders = this.sortOrdersNewestFirst([
                parsedPayload.order,
                ...this.cachedOrders.filter((o) => o.id !== normalized.id),
              ]);
            }
            this.notifyOrderListeners();
            return {
              synced: true,
              deduplicated: Boolean(parsedPayload.deduplicated),
              remoteBackupSent: Boolean(parsedPayload.remoteBackupSent),
              priceMismatch: Boolean(parsedPayload.priceMismatch),
              serverTotal: parsedPayload.serverTotal ?? parsedPayload.order?.total,
              serverSubtotal: parsedPayload.serverSubtotal ?? parsedPayload.order?.subtotal,
              serverDiscount: parsedPayload.serverDiscount ?? parsedPayload.order?.discount,
              couponCode: parsedPayload.couponCode ?? parsedPayload.order?.couponCode,
              clientQuotedTotal: parsedPayload.clientQuotedTotal,
              order: parsedPayload.order || normalized,
            };
          }

          // HTTP 202 (or 2xx degraded mode): e.g. Firestore quota failed, independent remote backup succeeded!
          const classified = classifyServerOrderResponse(res.status, parsedPayload);
          pendingOrderQueue.enqueue(parsedPayload.order || normalized, rawCartItems, {
            kind: classified.kind,
            code: classified.code,
            message: classified.message,
            retryAfterMs: classified.retryAfterMs,
            remoteBackupSent: Boolean(parsedPayload.remoteBackupSent),
          });
          this.scheduleNextPendingOrderFlush();
          this.notifyOrderListeners();
          return {
            synced: false,
            remoteBackupSent: Boolean(parsedPayload.remoteBackupSent),
            errorKind: classified.kind,
            errorMessage: parsedPayload.error,
            priceMismatch: Boolean(parsedPayload.priceMismatch),
            serverTotal: parsedPayload.serverTotal ?? parsedPayload.order?.total,
            serverSubtotal: parsedPayload.serverSubtotal ?? parsedPayload.order?.subtotal,
            serverDiscount: parsedPayload.serverDiscount ?? parsedPayload.order?.discount,
            couponCode: parsedPayload.couponCode ?? parsedPayload.order?.couponCode,
            clientQuotedTotal: parsedPayload.clientQuotedTotal,
            order: parsedPayload.order || normalized,
          };
        }

        // Only fall through to direct Firestore SDK when in explicit dev mode AND `/api/orders` returned 404
        if (!(res.status === 404 && isExplicitDevEnvironment())) {
          const classified = classifyServerOrderResponse(res.status, parsedPayload);
          pendingOrderQueue.enqueue(parsedPayload?.order || normalized, rawCartItems, {
            kind: classified.kind,
            code: classified.code,
            message: classified.message,
            retryAfterMs: classified.retryAfterMs,
            remoteBackupSent: Boolean(parsedPayload?.remoteBackupSent),
          });
          this.scheduleNextPendingOrderFlush();
          this.notifyOrderListeners();
          return {
            synced: false,
            remoteBackupSent: Boolean(parsedPayload?.remoteBackupSent),
            errorKind: classified.kind,
            errorMessage: parsedPayload?.error || classified.message,
            priceMismatch: Boolean(parsedPayload?.priceMismatch),
            serverTotal: parsedPayload?.serverTotal,
            serverSubtotal: parsedPayload?.serverSubtotal ?? parsedPayload?.order?.subtotal,
            serverDiscount: parsedPayload?.serverDiscount ?? parsedPayload?.order?.discount,
            couponCode: parsedPayload?.couponCode ?? parsedPayload?.order?.couponCode,
            clientQuotedTotal: parsedPayload?.clientQuotedTotal,
            order: parsedPayload?.order || normalized,
          };
        }
      } catch (networkErr) {
        const message = networkErr instanceof Error ? networkErr.message : String(networkErr);
        pendingOrderQueue.enqueue(normalized, rawCartItems, {
          kind: 'transient',
          code: 'network-error',
          message,
        });
        this.scheduleNextPendingOrderFlush();
        this.notifyOrderListeners();
        return { synced: false, errorKind: 'transient' };
      }
    }

    // 2. Explicit DEV-ONLY fallback when `/api/orders` returned 404
    if (isExplicitDevEnvironment()) {
      return this.persistOrderDirectToFirestoreFallback(normalized, rawCartItems);
    }

    pendingOrderQueue.enqueue(normalized, rawCartItems, {
      kind: 'transient',
      code: 'api-unavailable',
      message: 'Endpoint de pedidos temporalmente no disponible.',
    });
    this.scheduleNextPendingOrderFlush();
    return { synced: false, errorKind: 'transient' };
  }

  private async persistOrderDirectToFirestoreFallback(
    normalized: Order,
    rawCartItems: RawCheckoutItem[]
  ): Promise<SubmitOrderBackgroundResult> {
    try {
      const { db, doc, setDoc } = await getFirestoreSdk();
      const devOrder: Order = {
        ...normalized,
        verificationStatus: 'unverified_client_fallback',
      };
      await Promise.race([
        setDoc(doc(db, 'orders', devOrder.id), devOrder),
        new Promise<never>((_, reject) =>
          setTimeout(() => {
            const err = new Error('Tiempo de espera agotado al registrar el pedido.');
            (err as { code?: string }).code = 'deadline-exceeded';
            reject(err);
          }, 6000)
        ),
      ]);
      pendingOrderQueue.remove(normalized.id);
      this.scheduleNextPendingOrderFlush();
      this.notifyOrderListeners();
      return { synced: true, order: devOrder };
    } catch (error: unknown) {
      const errCode = (error as { code?: string })?.code || '';
      const errMsg = error instanceof Error ? error.message : String(error);
      if (errCode === 'already-exists') {
        pendingOrderQueue.remove(normalized.id);
        this.scheduleNextPendingOrderFlush();
        return { synced: true, deduplicated: true };
      }
      const kind = classifyOrderError(errCode, undefined, errMsg);
      pendingOrderQueue.enqueue(normalized, rawCartItems, {
        kind,
        code: errCode || 'firestore-error',
        message: errMsg,
      });
      this.scheduleNextPendingOrderFlush();
      return { synced: false, errorKind: kind };
    }
  }

  /**
   * Flushes due entries from `dulzara_pending_orders_v1` respecting exponential backoff,
   * global write-quota cooldown, cross-tab lock coordination, and NEVER silently discarding permanent errors.
   */
  async flushPendingOrders(options?: { ignoreCooldown?: boolean }): Promise<void> {
    const dueEntries = pendingOrderQueue.getDueEntries(options);
    if (dueEntries.length === 0) {
      this.scheduleNextPendingOrderFlush();
      return;
    }

    if (this.pendingOrderFlushInflight) {
      return this.pendingOrderFlushInflight;
    }

    // Cross-tab coordination: if another open tab is already flushing, skip duplicate network calls
    if (!pendingOrderQueue.acquireFlushLock(this.tabId)) {
      this.scheduleNextPendingOrderFlush();
      return;
    }

    this.pendingOrderFlushInflight = (async () => {
      try {
        for (const entry of dueEntries) {
          if (!options?.ignoreCooldown && pendingOrderQueue.isWriteQuotaCooldownActive()) {
            break;
          }
          const result = await this.submitOrderInBackground(entry.order, entry.rawItems, '', {
            isRetry: true,
            ignoreCooldown: Boolean(options?.ignoreCooldown),
          });
          if (result.errorKind === 'quota' || result.errorKind === 'rate_limited') {
            // Stop immediately on quota exhaustion or rate limiting — zero retry storms!
            break;
          }
        }
      } finally {
        pendingOrderQueue.releaseFlushLock(this.tabId);
        this.pendingOrderFlushInflight = null;
        this.scheduleNextPendingOrderFlush();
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
   * - Reads LIVE `orders/{orderId}`, `products/{productId}`, and `product_inventory/{productId}`
   *   INSIDE the Firestore transaction before performing ANY write.
   * - Validates REAL, AGGREGATED availability across ALL lines of an order (including duplicate lines
   *   of the same product & shade) BEFORE deducting anything. Never hides shortages with Math.max(0, ...).
   * - Never substitutes index 0 or another shade if the ordered product or shade was deleted;
   *   aborts atomically and requires manual admin review.
   * - Keeps L.A. Cosmetics items independent (0 physical warehouse deduction).
   * - Records an immutable `stockDeductionLedger` on confirmation and restores EXACTLY what was
   *   originally deducted when returning to `pendiente`, even if product provenance changed later.
   * - Writes `serverUpdatedAt: serverTimestamp()` and advances `settings/store.catalogVersion`
   *   atomically inside the same transaction when stock changes.
   */
  async updateOrderStatus(
    orderId: string,
    status: OrderStatus,
    notes?: string,
    options?: {
      allowTamperedOverride?: boolean;
      allowManualIntegrityOverride?: boolean;
      manualReviewReason?: string;
      verifyTimeoutMs?: number;
    }
  ): Promise<Order> {
    this.ensureAdminAuthorized();

    const existingOrder = this.cachedOrders.find((o) => o.id === orderId);
    if (!existingOrder) {
      throw new Error(`Pedido ${orderId} no encontrado.`);
    }

    const allowExplicitOverride = Boolean(
      options?.allowManualIntegrityOverride || options?.allowTamperedOverride
    );

    // Integrity safeguard before confirming/deducting inventory:
    // - Signed orders with VALID HMAC (`verified`) matching current commercial fingerprint -> proceed normally.
    // - Signed orders with INVALID HMAC (`tampered`) -> BLOCK confirmation & stock deduction until explicit manual override.
    // - Signed orders whose remote verification fails, times out, or lacks a valid verdict (`verification_unavailable`) ->
    //   BLOCK confirmation & stock deduction until explicit manual override.
    // - Legacy/unsigned orders (`!integrityTag`, `pending_manual_review`) -> allow manual confirmation normally.
    // - Commercial fingerprint is re-checked against LIVE Firestore data inside runTransaction() so
    //   a cached `verified` result can NEVER be reused for modified commercial data.
    const verifyOrderBeforeConfirm = async (
      orderToVerify: Order
    ): Promise<{ effectiveNotes: string | undefined; verifiedFingerprint: string }> => {
      const fingerprint = buildOrderIntegrityFingerprint(orderToVerify);
      if (status === 'pendiente' || !String(orderToVerify.integrityTag || '').trim()) {
        return { effectiveNotes: notes, verifiedFingerprint: fingerprint };
      }

      const cachedEntry = this.orderIntegrityCache.get(orderId);
      const hasFreshDefinitiveCache =
        cachedEntry &&
        cachedEntry.fingerprint === fingerprint &&
        (cachedEntry.check.status === 'verified' || cachedEntry.check.status === 'tampered');

      if (!hasFreshDefinitiveCache) {
        // Clear any stale entry before verifying current commercial data
        if (cachedEntry && cachedEntry.fingerprint !== fingerprint) {
          this.orderIntegrityCache.delete(orderId);
          delete this.orderIntegrityMap[orderId];
        }
        await this.verifyLoadedOrdersIntegrity([orderToVerify], {
          timeoutMs: options?.verifyTimeoutMs,
        });
      }

      const verdict = this.orderIntegrityMap[orderId];
      const matchesCurrentData = Boolean(verdict && verdict.fingerprint === fingerprint);

      if (matchesCurrentData && verdict?.status === 'verified' && verdict.verified === true) {
        return { effectiveNotes: notes, verifiedFingerprint: fingerprint };
      }

      if (matchesCurrentData && verdict?.status === 'tampered') {
        if (!allowExplicitOverride) {
          const tamperedErr = new Error(
            `Confirmación bloqueada: la firma de integridad del pedido #${orderId} no coincide con los datos guardados. Requiere revisión manual explícita antes de confirmar y descontar inventario.`
          ) as Error & { code?: string };
          tamperedErr.code = 'integrity-tampered';
          throw tamperedErr;
        }
        const adminEmail = authService.getCurrentUser()?.email || 'admin';
        const reasonText =
          String(options?.manualReviewReason || '').trim() || 'Aprobado tras verificación manual';
        const auditStamp = `[Revisión manual aprobada por firma inválida (${adminEmail}): ${reasonText}]`;
        const baseNotes = notes !== undefined ? notes : orderToVerify.statusNotes || '';
        return {
          effectiveNotes: baseNotes ? `${baseNotes}\n${auditStamp}` : auditStamp,
          verifiedFingerprint: fingerprint,
        };
      }

      // Signed order whose verification failed, timed out, or returned no valid verdict
      if (!matchesCurrentData) {
        this.orderIntegrityCache.delete(orderId);
        this.orderIntegrityMap[orderId] = {
          verified: false,
          status: 'verification_unavailable',
          reason: 'stale_or_missing_verdict',
          fingerprint,
        };
        this.notifyOrderListeners();
      }

      if (!allowExplicitOverride) {
        const unavailableErr = new Error(
          `Confirmación bloqueada: la verificación remota de integridad del pedido #${orderId} no está disponible temporalmente (${verdict?.reason || 'sin respuesta válida'}). Requiere revisión manual explícita antes de confirmar y descontar inventario.`
        ) as Error & { code?: string };
        unavailableErr.code = 'integrity-verification-unavailable';
        throw unavailableErr;
      }

      const adminEmail = authService.getCurrentUser()?.email || 'admin';
      const reasonText =
        String(options?.manualReviewReason || '').trim() ||
        'Aprobado manualmente sin verificación remota disponible';
      const auditStamp = `[Revisión manual aprobada — verificación remota inaccesible (${adminEmail}): ${reasonText}]`;
      const baseNotes = notes !== undefined ? notes : orderToVerify.statusNotes || '';
      return {
        effectiveNotes: baseNotes ? `${baseNotes}\n${auditStamp}` : auditStamp,
        verifiedFingerprint: fingerprint,
      };
    };

    let orderForVerification = existingOrder;
    let { effectiveNotes, verifiedFingerprint } = await verifyOrderBeforeConfirm(orderForVerification);

    const now = new Date().toISOString();
    let committedOrder: Order = existingOrder;
    const committedProducts = new Map<string, Product>();
    const committedInventory = new Map<string, ProductInventoryRecord>();
    let committedCatalogVersion = 0;

    const executeStatusTransaction = async (): Promise<void> => {
      committedProducts.clear();
      committedInventory.clear();
      committedCatalogVersion = 0;

      const sdk = await getFirestoreSdk();
      const { db, doc, runTransaction, serverTimestamp } = sdk;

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

        // Guard against commercial data modified in Firestore after cached/pre-tx verification:
        // NEVER reuse a verification verdict computed on stale commercial data!
        if (status !== 'pendiente' && String(liveOrder.integrityTag || '').trim()) {
          const liveFingerprint = buildOrderIntegrityFingerprint(liveOrder);
          if (liveFingerprint !== verifiedFingerprint) {
            const staleErr = new Error('live-order-commercial-data-changed') as Error & {
              code?: string;
              liveOrder?: Order;
            };
            staleErr.code = 'integrity-live-order-changed';
            staleErr.liveOrder = liveOrder;
            throw staleErr;
          }
        }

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

        const nextStatusNotes = effectiveNotes !== undefined ? effectiveNotes : liveOrder.statusNotes;
        if (
          liveOldStatus === status &&
          effectiveNotes === undefined &&
          liveWasStockDeducted === willStockBeDeducted
        ) {
          committedOrder = liveOrder;
          return;
        }

        const productUpdates: {
          ref: import('firebase/firestore').DocumentReference;
          updatedProd: Product;
          patch: Record<string, unknown>;
        }[] = [];
        const inventoryUpdates: {
          ref: import('firebase/firestore').DocumentReference;
          updatedInv: ProductInventoryRecord;
        }[] = [];
        let nextLedger: OrderStockDeductionEntry[] | undefined = liveOrder.stockDeductionLedger;

        if (stockDeltaFactor === -1) {
          // === CONFIRMATION / DEDUCTION PATH ===
          const allOrderItems = Array.isArray(liveOrder.items) ? liveOrder.items : [];
          const uniqueProductIds = Array.from(
            new Set(allOrderItems.map((it) => String(it?.productId || '').trim()).filter(Boolean))
          );

          // Firestore transactions require ALL reads before ANY writes
          const liveReads = await Promise.all(
            uniqueProductIds.map(async (pid) => {
              const prodRef = doc(db, 'products', pid);
              const invRef = doc(db, 'product_inventory', pid);
              const [prodSnap, invSnap] = await Promise.all([tx.get(prodRef), tx.get(invRef)]);
              return { pid, prodRef, prodSnap, invRef, invSnap };
            })
          );

          const liveProdById = new Map<
            string,
            {
              ref: import('firebase/firestore').DocumentReference;
              exists: boolean;
              prod?: Product;
            }
          >();
          const liveInvById = new Map<string, ProductInventoryRecord | null>();

          for (const entry of liveReads) {
            liveProdById.set(entry.pid, {
              ref: entry.prodRef,
              exists: entry.prodSnap.exists(),
              prod: entry.prodSnap.exists()
                ? normalizeProductWithShades({
                    ...(entry.prodSnap.data() as Product),
                    id: entry.pid,
                  })
                : undefined,
            });
            liveInvById.set(
              entry.pid,
              entry.invSnap.exists()
                ? normalizeInventoryRecord(
                    entry.pid,
                    entry.invSnap.data() as Partial<ProductInventoryRecord>
                  )
                : null
            );
          }

          // Aggregate requested own-stock quantities across ALL lines (handles duplicate lines!)
          interface AggregatedDemand {
            productId: string;
            productName: string;
            shadeId?: string;
            shadeName?: string;
            quantity: number;
          }
          const demandsByKey = new Map<string, AggregatedDemand>();
          const blockingErrors: string[] = [];

          for (const item of allOrderItems) {
            const qty = Math.floor(Number(item?.quantity) || 0);
            if (qty <= 0) continue;

            const pid = String(item?.productId || '').trim();
            if (!pid) {
              blockingErrors.push(
                `Ítem "${item?.name || 'sin referencia'}" no tiene ID de producto válido.`
              );
              continue;
            }

            // Keep L.A. Cosmetics items completely independent (never deduct physical warehouse stock)
            const orderLineSource = resolveOrderItemSource(item);
            const liveInv = liveInvById.get(pid);
            const cachedInv = this.getProductInventory(pid);
            const effectiveSource: ProductSource =
              orderLineSource === 'la_cosmetics'
                ? 'la_cosmetics'
                : liveInv
                ? liveInv.source
                : cachedInv.source;
            const liveProdEntry = liveProdById.get(pid);

            if (
              effectiveSource === 'la_cosmetics' ||
              liveProdEntry?.prod?.catalogAvailability === 'available'
            ) {
              continue;
            }

            if (!liveProdEntry?.exists || !liveProdEntry.prod) {
              blockingErrors.push(
                `El producto "${item.name || pid}" ya no existe en el catálogo.`
              );
              continue;
            }

            const liveProd = liveProdEntry.prod;
            const hasLiveShades = Array.isArray(liveProd.shades) && liveProd.shades.length > 0;
            const requestedShade = item.selectedShade;

            if (hasLiveShades) {
              if (!requestedShade || (!requestedShade.id && !requestedShade.name)) {
                blockingErrors.push(
                  `El producto "${liveProd.name}" requiere un tono/variante válido y el pedido no especifica uno.`
                );
                continue;
              }
              let matchedShade: ProductShade | undefined;
              if (requestedShade.id) {
                // Strict ID match — NEVER fall back to index 0 or another shade!
                matchedShade = liveProd.shades!.find((s) => s.id === requestedShade.id);
              } else if (requestedShade.name) {
                const targetName = requestedShade.name.trim().toLowerCase();
                matchedShade = liveProd.shades!.find(
                  (s) => s.name.trim().toLowerCase() === targetName
                );
              }

              if (!matchedShade) {
                blockingErrors.push(
                  `El tono/variante "${requestedShade.name || requestedShade.id}" de "${liveProd.name}" ya no existe.`
                );
                continue;
              }

              const key = `${pid}::shade::${matchedShade.id}`;
              const prev = demandsByKey.get(key);
              if (prev) {
                prev.quantity += qty;
              } else {
                demandsByKey.set(key, {
                  productId: pid,
                  productName: liveProd.name,
                  shadeId: matchedShade.id,
                  shadeName: matchedShade.name,
                  quantity: qty,
                });
              }
            } else {
              if (requestedShade && (requestedShade.id || requestedShade.name)) {
                blockingErrors.push(
                  `El tono/variante "${requestedShade.name || requestedShade.id}" de "${liveProd.name}" ya no existe.`
                );
                continue;
              }
              const key = `${pid}::base`;
              const prev = demandsByKey.get(key);
              if (prev) {
                prev.quantity += qty;
              } else {
                demandsByKey.set(key, {
                  productId: pid,
                  productName: liveProd.name,
                  quantity: qty,
                });
              }
            }
          }

          // Validate ALL aggregated demands against live physical stock BEFORE mutating anything
          const demandsByProduct = new Map<string, AggregatedDemand[]>();
          for (const demand of demandsByKey.values()) {
            const liveProd = liveProdById.get(demand.productId)?.prod;
            if (!liveProd) continue;

            if (demand.shadeId) {
              const liveShade = liveProd.shades?.find((s) => s.id === demand.shadeId);
              const available = Math.max(0, Number(liveShade?.stock) || 0);
              if (!liveShade) {
                blockingErrors.push(
                  `El tono/variante "${demand.shadeName || demand.shadeId}" de "${liveProd.name}" ya no existe.`
                );
                continue;
              }
              if (available < demand.quantity) {
                const missing = demand.quantity - available;
                const variantWord = liveProd.variantType || 'tono';
                blockingErrors.push(
                  `"${liveProd.name}" (${variantWord} "${liveShade.name}"): disponibles ${available}, solicitadas ${demand.quantity} (faltan ${missing} ${missing === 1 ? 'unidad' : 'unidades'}).`
                );
                continue;
              }
            } else {
              const available = Math.max(0, Number(liveProd.stock) || 0);
              if (available < demand.quantity) {
                const missing = demand.quantity - available;
                blockingErrors.push(
                  `"${liveProd.name}": disponibles ${available}, solicitadas ${demand.quantity} (faltan ${missing} ${missing === 1 ? 'unidad' : 'unidades'}).`
                );
                continue;
              }
            }

            const list = demandsByProduct.get(demand.productId) || [];
            list.push(demand);
            demandsByProduct.set(demand.productId, list);
          }

          if (blockingErrors.length > 0) {
            const validationErr = new Error(
              `No se puede confirmar el pedido por revisión de inventario: ${blockingErrors.join(' | ')}`
            ) as Error & { code?: string };
            validationErr.code = 'inventory-validation';
            throw validationErr;
          }

          // All validations passed -> apply exact deductions (strictly available - qty, never clamped!)
          const ledger: OrderStockDeductionEntry[] = [];
          for (const [pid, demands] of demandsByProduct.entries()) {
            const liveProdEntry = liveProdById.get(pid)!;
            const liveProd = liveProdEntry.prod!;
            let nextShades =
              Array.isArray(liveProd.shades) && liveProd.shades.length > 0
                ? liveProd.shades.map((s) => ({ ...s }))
                : undefined;
            let nextStock = Math.max(0, Number(liveProd.stock) || 0);

            for (const demand of demands) {
              if (demand.shadeId && nextShades) {
                nextShades = nextShades.map((s) =>
                  s.id === demand.shadeId
                    ? { ...s, stock: (Number(s.stock) || 0) - demand.quantity }
                    : s
                );
                nextStock = computeProductStock(nextShades, nextStock);
              } else {
                nextStock = nextStock - demand.quantity;
              }

              ledger.push(
                sanitizeForFirestore({
                  productId: demand.productId,
                  productName: demand.productName,
                  ...(demand.shadeId ? { shadeId: demand.shadeId } : {}),
                  ...(demand.shadeName ? { shadeName: demand.shadeName } : {}),
                  quantity: demand.quantity,
                })
              );
            }

            const updatedProd: Product = {
              ...liveProd,
              ...(nextShades ? { shades: nextShades } : {}),
              stock: nextStock,
              updatedAt: now,
            };
            productUpdates.push({
              ref: liveProdEntry.ref,
              updatedProd,
              patch: sanitizeForFirestore({
                stock: updatedProd.stock,
                ...(updatedProd.shades ? { shades: updatedProd.shades } : {}),
                updatedAt: now,
              }),
            });
          }

          nextLedger = ledger;
        } else if (stockDeltaFactor === 1) {
          // === RESTORATION PATH (returning confirmed/active order -> pendiente) ===
          // Strictly restore ONLY what was actually deducted at confirmation time (`stockDeductionLedger`),
          // even if the product's provenance (nuestro_stock <-> la_cosmetics) changed afterwards!
          let restoreEntries: OrderStockDeductionEntry[] = [];
          if (Array.isArray(liveOrder.stockDeductionLedger)) {
            restoreEntries = liveOrder.stockDeductionLedger.filter(
              (entry) => entry && entry.productId && Number(entry.quantity) > 0
            );
          } else {
            // Legacy confirmed order without stockDeductionLedger: reconstruct strictly from own-stock lines
            const legacyMap = new Map<string, OrderStockDeductionEntry>();
            for (const item of liveOrder.items || []) {
              if (resolveOrderItemSource(item) !== 'nuestro_stock') continue;
              const qty = Math.floor(Number(item.quantity) || 0);
              if (qty <= 0 || !item.productId) continue;
              const shadeId = item.selectedShade?.id;
              const shadeName = item.selectedShade?.name;
              const key = shadeId
                ? `${item.productId}::shade::${shadeId}`
                : shadeName
                ? `${item.productId}::shadename::${shadeName.trim().toLowerCase()}`
                : `${item.productId}::base`;
              const prev = legacyMap.get(key);
              if (prev) {
                prev.quantity += qty;
              } else {
                legacyMap.set(key, {
                  productId: item.productId,
                  productName: item.name,
                  ...(shadeId ? { shadeId } : {}),
                  ...(shadeName ? { shadeName } : {}),
                  quantity: qty,
                });
              }
            }
            restoreEntries = Array.from(legacyMap.values());
          }

          const uniqueRestoreProductIds = Array.from(
            new Set(restoreEntries.map((e) => e.productId))
          );

          if (uniqueRestoreProductIds.length > 0) {
            const liveReads = await Promise.all(
              uniqueRestoreProductIds.map(async (pid) => {
                const prodRef = doc(db, 'products', pid);
                const invRef = doc(db, 'product_inventory', pid);
                const [prodSnap, invSnap] = await Promise.all([tx.get(prodRef), tx.get(invRef)]);
                return { pid, prodRef, prodSnap, invRef, invSnap };
              })
            );

            const byPid = new Map(liveReads.map((r) => [r.pid, r]));
            const entriesByPid = new Map<string, OrderStockDeductionEntry[]>();
            for (const entry of restoreEntries) {
              const list = entriesByPid.get(entry.productId) || [];
              list.push(entry);
              entriesByPid.set(entry.productId, list);
            }

            const blockingErrors: string[] = [];

            for (const [pid, entries] of entriesByPid.entries()) {
              const readEntry = byPid.get(pid);
              if (!readEntry || !readEntry.prodSnap.exists()) {
                const label = entries[0]?.productName || pid;
                blockingErrors.push(
                  `El producto "${label}" ya no existe; requiere revisión administrativa antes de restaurar inventario.`
                );
                continue;
              }

              const liveProd = normalizeProductWithShades({
                ...(readEntry.prodSnap.data() as Product),
                id: pid,
              });
              let nextShades =
                Array.isArray(liveProd.shades) && liveProd.shades.length > 0
                  ? liveProd.shades.map((s) => ({ ...s }))
                  : undefined;
              let nextStock = Math.max(0, Number(liveProd.stock) || 0);
              let totalRestoredForProduct = 0;

              for (const entry of entries) {
                const qty = Math.floor(Number(entry.quantity) || 0);
                if (qty <= 0) continue;

                if (entry.shadeId || entry.shadeName) {
                  if (!nextShades || nextShades.length === 0) {
                    blockingErrors.push(
                      `El tono/variante "${entry.shadeName || entry.shadeId}" de "${liveProd.name}" ya no existe; requiere revisión administrativa antes de restaurar inventario.`
                    );
                    continue;
                  }
                  const targetIdx = entry.shadeId
                    ? nextShades.findIndex((s) => s.id === entry.shadeId)
                    : nextShades.findIndex(
                        (s) =>
                          s.name.trim().toLowerCase() ===
                          String(entry.shadeName || '').trim().toLowerCase()
                      );
                  if (targetIdx === -1) {
                    blockingErrors.push(
                      `El tono/variante "${entry.shadeName || entry.shadeId}" de "${liveProd.name}" ya no existe; requiere revisión administrativa antes de restaurar inventario.`
                    );
                    continue;
                  }
                  nextShades = nextShades.map((s, idx) =>
                    idx === targetIdx ? { ...s, stock: (Number(s.stock) || 0) + qty } : s
                  );
                  nextStock = computeProductStock(nextShades, nextStock);
                  totalRestoredForProduct += qty;
                } else {
                  if (nextShades && nextShades.length > 0) {
                    blockingErrors.push(
                      `El producto "${liveProd.name}" ahora usa tonos/variantes y no permite restaurar existencias sin especificar tono.`
                    );
                    continue;
                  }
                  nextStock = nextStock + qty;
                  totalRestoredForProduct += qty;
                }
              }

              if (blockingErrors.length > 0) continue;

              const updatedProd: Product = {
                ...liveProd,
                ...(nextShades ? { shades: nextShades } : {}),
                stock: nextStock,
                updatedAt: now,
              };
              productUpdates.push({
                ref: readEntry.prodRef,
                updatedProd,
                patch: sanitizeForFirestore({
                  stock: updatedProd.stock,
                  ...(updatedProd.shades ? { shades: updatedProd.shades } : {}),
                  updatedAt: now,
                }),
              });

              // If provenance changed from nuestro_stock -> la_cosmetics after confirmation,
              // also restore the physicalStockBackup count so warehouse stock is never lost!
              if (readEntry.invSnap.exists() && totalRestoredForProduct > 0) {
                const liveInv = normalizeInventoryRecord(
                  pid,
                  readEntry.invSnap.data() as Partial<ProductInventoryRecord>
                );
                if (liveInv.source === 'la_cosmetics') {
                  const updatedInv = sanitizeForFirestore(
                    normalizeInventoryRecord(pid, {
                      ...liveInv,
                      physicalStockBackup:
                        (Number(liveInv.physicalStockBackup) || 0) + totalRestoredForProduct,
                      updatedAt: now,
                    })
                  );
                  inventoryUpdates.push({
                    ref: readEntry.invRef,
                    updatedInv,
                  });
                }
              }
            }

            if (blockingErrors.length > 0) {
              const validationErr = new Error(
                `No se puede restaurar el inventario automáticamente: ${blockingErrors.join(' | ')}`
              ) as Error & { code?: string };
              validationErr.code = 'inventory-validation';
              throw validationErr;
            }
          }

          nextLedger = [];
        }

        // Perform all transactional writes atomically
        for (const item of productUpdates) {
          tx.set(item.ref, item.patch, { merge: true });
          committedProducts.set(item.updatedProd.id, item.updatedProd);
        }
        for (const invItem of inventoryUpdates) {
          tx.set(invItem.ref, invItem.updatedInv, { merge: true });
          committedInventory.set(invItem.updatedInv.productId, invItem.updatedInv);
        }

        if (productUpdates.length > 0) {
          const sentinel = this.buildCatalogSentinelPatch();
          tx.set(doc(db, 'settings', 'store'), sentinel, { merge: true });
          committedCatalogVersion = sentinel.catalogVersion;
        }

        const nextOrderPatch = sanitizeForFirestore({
          status,
          stockDeducted: willStockBeDeducted,
          ...(nextLedger !== undefined ? { stockDeductionLedger: nextLedger } : {}),
          ...(nextStatusNotes !== undefined ? { statusNotes: nextStatusNotes } : {}),
          updatedAt: now,
          serverUpdatedAt: serverTimestamp(),
        });
        tx.set(orderRef, nextOrderPatch, { merge: true });

        committedOrder = {
          ...liveOrder,
          status,
          stockDeducted: willStockBeDeducted,
          ...(nextLedger !== undefined ? { stockDeductionLedger: nextLedger } : {}),
          statusNotes: nextStatusNotes,
          updatedAt: now,
        };
      });
    };

    try {
      await executeStatusTransaction();
    } catch (firestoreErr) {
      const staleInfo = firestoreErr as { code?: string; liveOrder?: Order } | null;
      if (staleInfo?.code === 'integrity-live-order-changed' && staleInfo.liveOrder) {
        // Commercial data changed in Firestore since cached/pre-tx verification:
        // invalidate stale verdict, re-verify LIVE commercial data, and retry once only if valid/approved.
        const liveOrder = staleInfo.liveOrder;
        this.cachedOrders = this.cachedOrders.map((o) => (o.id === orderId ? liveOrder : o));
        this.orderIntegrityCache.delete(orderId);
        delete this.orderIntegrityMap[orderId];
        this.notifyOrderListeners();

        const rechecked = await verifyOrderBeforeConfirm(liveOrder);
        effectiveNotes = rechecked.effectiveNotes;
        verifiedFingerprint = rechecked.verifiedFingerprint;

        try {
          await executeStatusTransaction();
        } catch (retryErr) {
          throw this.formatFirestoreAdminError(
            retryErr,
            'No se pudo actualizar el estado del pedido en Firebase.'
          );
        }
      } else {
        throw this.formatFirestoreAdminError(
          firestoreErr,
          'No se pudo actualizar el estado del pedido en Firebase.'
        );
      }
    }

    if (committedProducts.size > 0) {
      this.cachedProducts = this.cachedProducts.map(
        (p) => committedProducts.get(p.id) || p
      );
      this.saveProductsToLocalStorage();
      this.notifyProductListeners();
      if (committedCatalogVersion > 0) {
        this.setStoredCatalogVersion(committedCatalogVersion);
        this.markLocalAdminWriteNow();
        this.pendingCatalogRevalidateVersion = committedCatalogVersion;
      }
      this.scheduleCatalogRevalidation();
    }

    if (committedInventory.size > 0) {
      const nextInv = { ...this.cachedInventory };
      for (const [pid, invRecord] of committedInventory.entries()) {
        nextInv[pid] = invRecord;
      }
      this.cachedInventory = nextInv;
      this.notifyInventoryListeners();
    }

    this.cachedOrders = this.cachedOrders.map((o) =>
      o.id === orderId ? committedOrder : o
    );
    this.notifyOrderListeners();

    return committedOrder;
  }

  /**
   * Deletes an invoice AND writes its deletion tombstone (`order_deletions/{orderId}`)
   * with authoritative `serverDeletedAt: serverTimestamp()` inside a SINGLE atomic `writeBatch()`.
   * Falls back to plain `deleteDoc` ONLY if older deployed rules reject `/order_deletions`.
   */
  async deleteOrder(orderId: string): Promise<boolean> {
    this.ensureAdminAuthorized();

    const deletedAtIso = new Date().toISOString();
    try {
      const { db, doc, writeBatch, deleteDoc, serverTimestamp } = await getFirestoreSdk();
      try {
        const batch = writeBatch(db);
        batch.delete(doc(db, 'orders', orderId));
        batch.set(doc(db, 'order_deletions', orderId), {
          orderId,
          deletedAt: deletedAtIso,
          serverDeletedAt: serverTimestamp(),
        });
        await batch.commit();
      } catch (batchErr) {
        if (!isPermissionDeniedError(batchErr)) {
          throw batchErr;
        }
        // Backwards-compatible fallback ONLY while older firestore.rules without /order_deletions are active
        await deleteDoc(doc(db, 'orders', orderId));
      }
    } catch (error) {
      throw this.formatFirestoreAdminError(
        error,
        'No se pudo eliminar el pedido en Firebase.'
      );
    }

    this.removePendingOrder(orderId);
    this.cachedOrders = this.cachedOrders.filter((o) => o.id !== orderId);
    delete this.orderIntegrityMap[orderId];
    this.orderIntegrityCache.delete(orderId);
    if (this.ordersServerCount > 0) {
      this.ordersServerCount -= 1;
    }
    // Never advance authoritative `ordersServerWatermarkMs` with local browser clock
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
    await this.bumpCatalogSentinelImmediate();
    this.scheduleCatalogRevalidation();
  }

  getSettings(): StoreSettings {
    return this.cachedSettings;
  }

  async saveSettings(newSettings: Partial<StoreSettings>): Promise<StoreSettings> {
    this.ensureAdminAuthorized();
    const normalized = normalizeStoreSettings({ ...this.cachedSettings, ...newSettings });
    const cleanNext = buildFirestoreStoreSettingsPayload(normalized);
    const cleanCurrent = buildFirestoreStoreSettingsPayload(this.cachedSettings);

    // No-op diff guard: avoid burning Firestore write units when nothing changed
    if (JSON.stringify(cleanCurrent) === JSON.stringify(cleanNext)) {
      return normalized;
    }

    const sentinel = this.buildCatalogSentinelPatch();
    const firestorePayload = sanitizeForFirestore(
      buildFirestoreStoreSettingsPayload(normalized, sentinel)
    );
    try {
      const { db, doc, setDoc } = await getFirestoreSdk();
      // Full clean setDoc (without merge) ensures any legacy stray key (e.g. `id`)
      // on `settings/store` is purged so `isValidStoreSettings` hasOnly(...) passes cleanly.
      await setDoc(doc(db, 'settings', 'store'), firestorePayload);
    } catch (error) {
      throw this.formatFirestoreAdminError(
        error,
        'No se pudo guardar la configuración de la tienda en Firebase.'
      );
    }

    this.setStoredCatalogVersion(sentinel.catalogVersion);
    this.markLocalAdminWriteNow();
    this.pendingCatalogRevalidateVersion = sentinel.catalogVersion;
    this.cachedSettings = normalized;
    safeLocalStorage.setItem('dulzara_settings_v1', JSON.stringify(normalized));
    this.notifySettingsListeners();
    this.scheduleCatalogRevalidation();

    return normalized;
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
      await this.bumpCatalogSentinelImmediate();
      this.scheduleCatalogRevalidation();
    }

    return {
      migratedImages,
      updatedDocs,
      failed,
      savedKB: Math.round(savedBytes / 1024),
    };
  }

  /**
   * Test-only state reset hook so automated tests execute the REAL StoreService methods cleanly.
   */
  __resetForTesting(options?: {
    products?: Product[];
    brands?: Brand[];
    categories?: CategoryItem[];
    settings?: StoreSettings;
    orders?: Order[];
    inventory?: Record<string, ProductInventoryRecord>;
    catalogVersion?: number;
  }): void {
    if (this.pendingFlushTimer) {
      clearTimeout(this.pendingFlushTimer);
      this.pendingFlushTimer = null;
    }
    if (this.catalogRevalidateTimer) {
      clearTimeout(this.catalogRevalidateTimer);
      this.catalogRevalidateTimer = null;
    }
    this.ordersSyncGeneration += 1;
    this.activeAdminUid = authService.getCurrentUser()?.uid || null;
    this.lastWrittenCatalogVersion = 0;
    this.pendingCatalogRevalidateVersion = 0;
    this.cachedProducts = options?.products ? [...options.products] : [];
    this.cachedBrands = options?.brands ? [...options.brands] : [];
    this.cachedCategories = options?.categories ? [...options.categories] : [];
    this.hasFirestoreCategories = this.cachedCategories.length > 0;
    this.hasLoadedBrands = this.cachedBrands.length > 0;
    this.cachedSettings = options?.settings ? { ...options.settings } : { ...DEFAULT_SETTINGS };
    this.cachedOrders = options?.orders ? [...options.orders] : [];
    this.orderIntegrityMap = {};
    this.orderIntegrityCache.clear();
    this.lastTabSyncAt = {};
    this.cachedInventory = options?.inventory ? { ...options.inventory } : {};
    this.lastAdminSyncAt = 0;
    this.lastOrdersSyncAt = 0;
    this.lastOrdersDeltaCount = 0;
    this.lastOrdersDeletedCount = 0;
    this.lastOrdersSyncMode = 'none';
    this.ordersLoadStatus = 'idle';
    this.ordersErrorMessage = undefined;
    this.ordersErrorKind = undefined;
    this.ordersTruncated = false;
    this.ordersWatermarkIso = '';
    this.ordersServerWatermarkMs = 0;
    this.ordersHasLegacyWithoutServerTs = false;
    this.ordersServerCount = -1;
    this.ordersHasLegacyWithoutUpdatedAt = false;
    this.hasLoadedOrdersInSession = false;
    this.adminSyncInflight = null;
    this.ordersSyncInflight = null;
    this.tabSyncInflight = {};
    this.pendingOrderFlushInflight = null;
    safeLocalStorage.removeItem('dulzara_catalog_synced_at');
    safeLocalStorage.removeItem('dulzara_catalog_etag');
    safeLocalStorage.removeItem('dulzara_local_admin_write_at');
    safeLocalStorage.removeItem('dulzara_remote_backup_configured');
    if (typeof options?.catalogVersion === 'number' && options.catalogVersion > 0) {
      safeLocalStorage.setItem('dulzara_catalog_version', String(options.catalogVersion));
    } else {
      safeLocalStorage.removeItem('dulzara_catalog_version');
    }
    safeSessionStorage.removeItem('dulzara_sdk_fallback_at');
    pendingOrderQueue.clearAll();
  }
}

export const storeService = new StoreService();



