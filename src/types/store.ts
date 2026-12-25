export type ProductCategory =
  | 'Rostro'
  | 'Ojos y Cejas'
  | 'Labios'
  | 'Skincare y Cuidado'
  | 'Kits y Accesorios';

export const OFFICIAL_CATEGORIES: ProductCategory[] = [
  'Rostro',
  'Ojos y Cejas',
  'Labios',
  'Skincare y Cuidado',
  'Kits y Accesorios',
];

export interface SubcategoryItem {
  id: string;
  name: string;
  slug: string;
  imageUrl?: string;
  order: number;
}

export interface CategoryItem {
  id: string;
  name: string;
  slug: string;
  description?: string;
  imageUrl?: string;
  order: number;
  subcategories: SubcategoryItem[];
  createdAt?: string;
  updatedAt?: string;
}

export type VariantType = 'tono' | 'aroma' | 'estilo';
export type ShadeFinish = 'matte' | 'glossy' | 'shimmer';

/**
 * Neutral public storefront availability mode.
 * Never reveals supplier name, provenance, or internal acquisition cost.
 * - 'in_stock' (or omitted): standard physical stock counting (`stock > 0`)
 * - 'available': available for customer order without displaying physical warehouse unit counts (bajo pedido)
 * - 'unavailable': temporarily unavailable to customers
 */
export type CatalogAvailability = 'in_stock' | 'available' | 'unavailable';

/** Customer-facing commercial availability state (never reveals internal supplier provenance) */
export type CommercialAvailability = 'immediate' | 'on_demand' | 'out_of_stock';

/** Storefront sorting options */
export type CatalogSortOption = 'all' | 'price_asc' | 'price_desc';

/** Admin-only product provenance (stored exclusively in private /product_inventory/{productId}) */
export type ProductSource = 'nuestro_stock' | 'la_cosmetics';

/** Admin-only supplier fulfillment availability for L.A. Cosmetics products */
export type SupplierAvailabilityStatus =
  | 'disponible'
  | 'agotado_temporal'
  | 'pendiente_confirmacion';

/** Neutral fulfillment snapshot stored on each OrderItem at order creation time */
export type OrderFulfillmentType = 'stock' | 'catalog';

/** Admin-only private inventory record linked 1:1 with Product via productId */
export interface ProductInventoryRecord {
  productId: string;
  source: ProductSource;
  supplierStatus?: SupplierAvailabilityStatus;
  supplierCost?: number; // Internal acquisition cost in COP (never exposed publicly)
  physicalStockBackup?: number; // Preserves prior physical stock if switched temporarily to supplier
  updatedAt: string;
}

export interface ProductShade {
  id: string;
  name: string;
  colorHex: string;
  finish?: ShadeFinish;
  hint?: string;
  stock: number;
  available?: boolean; // Used when catalogAvailability === 'available' (no simulated stock quantities)
  imageUrl?: string;
}

export interface SelectedShade {
  id: string;
  name: string;
  colorHex: string;
  finish?: string;
}

export interface Brand {
  id: string;
  name: string;
  slug: string;
  logoUrl: string;
  description?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Product {
  id: string;
  name: string;
  slug: string;
  description: string;
  shortDescription: string;
  price: number; // in COP
  originalPrice?: number; // for showing discount
  category: ProductCategory | string;
  categoryId?: string;
  subcategory?: string;
  subcategoryId?: string;
  stock: number;
  catalogAvailability?: CatalogAvailability;
  imageUrl: string;
  galleryImages?: string[];
  isFeatured?: boolean;
  isRecognizedBrand?: boolean;
  brandId?: string;
  benefits?: string[];
  ingredients?: string;
  howToUse?: string;
  variantType?: VariantType; // por defecto 'tono'
  shades?: ProductShade[];
  createdAt: string;
  updatedAt: string;
}

export interface CartItem {
  product: Product;
  quantity: number;
  selectedShade?: SelectedShade;
}

export interface CustomerInfo {
  fullName: string;
  phone: string; // WhatsApp
  department: string;
  city: string;
  address: string;
  neighborhood: string;
  notes?: string;
}

export type OrderStatus = 'pendiente' | 'confirmado' | 'preparando' | 'enviado' | 'entregado';

export interface OrderItem {
  productId: string;
  name: string;
  price: number;
  quantity: number;
  imageUrl: string;
  variantType?: VariantType;
  selectedShade?: SelectedShade;
  fulfillmentType?: OrderFulfillmentType; // Immutable provenance snapshot captured at order time
}

export type OrderVerificationStatus =
  | 'server_verified'
  | 'backup_verified'
  | 'pending_manual_review'
  | 'unverified_client_fallback';

export interface OrderStockDeductionEntry {
  productId: string;
  productName?: string;
  shadeId?: string;
  shadeName?: string;
  quantity: number;
}

export type CouponType = 'percent' | 'fixed' | 'free_shipping';

export interface Coupon {
  code: string;
  type: CouponType;
  value: number;
  minSubtotal: number;
  maxUses?: number;
  usedCount: number;
  startsAt?: string;
  expiresAt?: string;
  active: boolean;
  description?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AppliedCoupon {
  kind?: 'coupon' | 'loyalty_redemption';
  code: string;
  type: CouponType;
  value: number;
  minSubtotal: number;
  expiresAt?: string;
}

export interface OrderAttribution {
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  utmContent?: string;
  hasTtclid?: boolean;
  hasFbclid?: boolean;
  landingSlug?: string;
}

export interface PromoLanding {
  slug: string;
  title: string;
  subtitle?: string;
  heroImageUrl: string;
  productIds: string[];
  couponCode?: string;
  ctaText: string;
  badgeText?: string;
  active: boolean;
  startsAt?: string;
  expiresAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Order {
  id: string;
  customer: CustomerInfo;
  items: OrderItem[];
  subtotal: number;
  couponCode?: string;
  discount?: number;
  shippingCost: number;
  total: number;
  status: OrderStatus;
  stockDeducted?: boolean;
  stockDeductionLedger?: OrderStockDeductionEntry[];
  statusNotes?: string;
  whatsappSent: boolean;
  createdAt: string;
  updatedAt: string;
  serverUpdatedAt?: unknown;
  verificationStatus?: OrderVerificationStatus;
  priceMismatch?: boolean;
  clientQuotedTotal?: number;
  integrityTag?: string;
  attribution?: OrderAttribution;
}

export interface StoreSettings {
  brandName: string;
  whatsappNumber: string; // e.g. "573105551234"
  freeShippingThreshold: number; // e.g. 120000 COP
  standardShippingCost: number; // e.g. 10000 COP (legacy fallback)
  barranquillaShippingCost: number; // e.g. 10000 COP
  soledadShippingCost: number; // e.g. 10000 COP
  instagramHandle: string;
  contactEmail: string;
  cityOrigin: string;
  // Optional delivery ETA settings allowlisted in firestore.rules
  immediateDeliveryEta?: string;
  onDemandDeliveryEta?: string;
  mixedOrderDeliveryNote?: string;
  // Hero Customization
  heroKicker?: string;
  heroTitle?: string;
  heroSubtitle?: string;
  heroBadgeText?: string;
  heroImageUrl?: string;
  heroButtonText?: string;
}
