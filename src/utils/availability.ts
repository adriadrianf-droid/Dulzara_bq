import {
  Product,
  ProductShade,
  CartItem,
  OrderItem,
  StoreSettings,
  CatalogAvailability,
  CommercialAvailability,
  ProductSource,
  SupplierAvailabilityStatus,
} from '../types/store';

/** Maximum quantity per line item when an item is available without counted physical stock */
export const MAX_NON_PHYSICAL_ORDER_QTY = 10;

export const DEFAULT_IMMEDIATE_DELIVERY_ETA =
  'Mismo día o 24 horas en Barranquilla y Soledad';
export const DEFAULT_ON_DEMAND_DELIVERY_ETA =
  '2 a 4 días hábiles en Barranquilla y Soledad';
export const DEFAULT_MIXED_ORDER_DELIVERY_NOTE =
  'Tu pedido incluye referencias con distintos tiempos de preparación. Podemos despacharlo completo en 2 a 4 días hábiles o coordinar las entregas contigo por WhatsApp.';

const BANNED_PUBLIC_STATUS_RE =
  /entrega inmediata|bajo pedido|pendiente de confirmaci[oó]n|disponible para|disponible bajo/i;

function sanitizePublicDeliveryCopy(raw: string | undefined, fallback: string): string {
  const trimmed = raw?.trim();
  if (!trimmed || BANNED_PUBLIC_STATUS_RE.test(trimmed)) {
    return fallback;
  }
  return trimmed;
}

/**
 * Returns true if the product uses physical warehouse stock counting (`Nuestro stock`).
 * Neutral helper for public storefront — does not expose provenance names.
 */
export function hasCountedPhysicalStock(product: Product): boolean {
  return (
    product.catalogAvailability !== 'available' &&
    product.catalogAvailability !== 'unavailable'
  );
}

/**
 * Returns whether a specific shade/variant is purchasable on the public storefront.
 */
export function isCatalogShadeAvailable(
  product: Product,
  shade: ProductShade
): boolean {
  if (product.catalogAvailability === 'unavailable') return false;
  if (product.catalogAvailability === 'available') {
    return shade.available !== false;
  }
  return (Number(shade.stock) || 0) > 0;
}

/**
 * Returns whether a product is purchasable on the public storefront.
 * Supports both physically-stocked products (`stock > 0`) and on-demand available products
 * (`catalogAvailability === 'available'`) without simulating warehouse quantities.
 */
export function isCatalogProductAvailable(product: Product): boolean {
  if (product.catalogAvailability === 'unavailable') return false;
  if (product.catalogAvailability === 'available') {
    if (Array.isArray(product.shades) && product.shades.length > 0) {
      return product.shades.some((s) => s.available !== false);
    }
    return true;
  }
  if (Array.isArray(product.shades) && product.shades.length > 0) {
    return product.shades.some((s) => (Number(s.stock) || 0) > 0);
  }
  return (Number(product.stock) || 0) > 0;
}

/**
 * Commercial storefront availability state derived strictly from neutral public product fields.
 * Never reveals internal provenance or supplier names.
 */
export function getCommercialAvailability(
  product: Product,
  selectedShade?: ProductShade | null
): CommercialAvailability {
  if (selectedShade) {
    if (!isCatalogShadeAvailable(product, selectedShade)) return 'out_of_stock';
    return product.catalogAvailability === 'available' ? 'on_demand' : 'immediate';
  }
  if (!isCatalogProductAvailable(product)) return 'out_of_stock';
  if (product.catalogAvailability === 'available') return 'on_demand';
  return 'immediate';
}

export function getCommercialAvailabilityMeta(
  status: CommercialAvailability,
  settings?: StoreSettings
): {
  label: string;
  shortLabel: string;
  etaText: string;
} {
  const immediateEta = sanitizePublicDeliveryCopy(
    settings?.immediateDeliveryEta,
    DEFAULT_IMMEDIATE_DELIVERY_ETA
  );
  const onDemandEta = sanitizePublicDeliveryCopy(
    settings?.onDemandDeliveryEta,
    DEFAULT_ON_DEMAND_DELIVERY_ETA
  );

  switch (status) {
    case 'immediate':
      return {
        label: 'Plazo estimado de entrega',
        shortLabel: '',
        etaText: immediateEta,
      };
    case 'on_demand':
      return {
        label: 'Plazo estimado de entrega',
        shortLabel: '',
        etaText: onDemandEta,
      };
    case 'out_of_stock':
    default:
      return {
        label: 'Agotado',
        shortLabel: 'Agotado',
        etaText: 'Consúltanos por WhatsApp para avisarte apenas regrese.',
      };
  }
}

export interface CartDeliverySummary {
  mode: 'empty' | 'immediate' | 'on_demand' | 'mixed';
  immediateUnits: number;
  onDemandUnits: number;
  immediateLines: number;
  onDemandLines: number;
  title: string;
  description: string;
  headline: string;
  etaText: string;
  detailNote: string;
  whatsappNote: string;
}

/**
 * Computes customer-facing delivery expectations for the current shopping bag or checkout.
 * Communicates clear delivery timeframes before confirmation without exposing internal sourcing or status labels.
 */
export function getCartDeliverySummary(
  items: CartItem[],
  settings?: StoreSettings
): CartDeliverySummary {
  const immediateEta = sanitizePublicDeliveryCopy(
    settings?.immediateDeliveryEta,
    DEFAULT_IMMEDIATE_DELIVERY_ETA
  );
  const onDemandEta = sanitizePublicDeliveryCopy(
    settings?.onDemandDeliveryEta,
    DEFAULT_ON_DEMAND_DELIVERY_ETA
  );
  const mixedNote = sanitizePublicDeliveryCopy(
    settings?.mixedOrderDeliveryNote,
    DEFAULT_MIXED_ORDER_DELIVERY_NOTE
  );

  let immediateUnits = 0;
  let onDemandUnits = 0;
  let immediateLines = 0;
  let onDemandLines = 0;

  for (const item of items) {
    const status = getCommercialAvailability(item.product);
    if (status === 'on_demand') {
      onDemandUnits += item.quantity;
      onDemandLines += 1;
    } else {
      immediateUnits += item.quantity;
      immediateLines += 1;
    }
  }

  if (items.length === 0) {
    return {
      mode: 'empty',
      immediateUnits: 0,
      onDemandUnits: 0,
      immediateLines: 0,
      onDemandLines: 0,
      title: '',
      description: '',
      headline: '',
      etaText: '',
      detailNote: '',
      whatsappNote: '',
    };
  }

  if (immediateLines > 0 && onDemandLines > 0) {
    const title = 'Plazo estimado de entrega';
    return {
      mode: 'mixed',
      immediateUnits,
      onDemandUnits,
      immediateLines,
      onDemandLines,
      title,
      description: mixedNote,
      headline: title,
      etaText: onDemandEta,
      detailNote: mixedNote,
      whatsappNote: `${onDemandEta}. Tu pedido incluye referencias con distintos tiempos de preparación y coordinaremos el envío por WhatsApp.`,
    };
  }

  if (onDemandLines > 0) {
    const title = 'Plazo estimado de entrega';
    const desc = `${onDemandEta}. Coordinaremos el envío de tu pedido por WhatsApp.`;
    return {
      mode: 'on_demand',
      immediateUnits: 0,
      onDemandUnits,
      immediateLines: 0,
      onDemandLines,
      title,
      description: desc,
      headline: title,
      etaText: onDemandEta,
      detailNote: desc,
      whatsappNote: onDemandEta,
    };
  }

  const title = 'Plazo estimado de entrega';
  return {
    mode: 'immediate',
    immediateUnits,
    onDemandUnits: 0,
    immediateLines,
    onDemandLines: 0,
    title,
    description: immediateEta,
    headline: title,
    etaText: immediateEta,
    detailNote: immediateEta,
    whatsappNote: immediateEta,
  };
}

/**
 * Returns the maximum orderable quantity for a product (or specific shade) in cart/checkout.
 */
export function getMaxOrderQuantity(
  product: Product,
  shade?: ProductShade | null
): number {
  if (product.catalogAvailability === 'unavailable') return 0;
  if (product.catalogAvailability === 'available') {
    if (shade) {
      return shade.available !== false ? MAX_NON_PHYSICAL_ORDER_QTY : 0;
    }
    return isCatalogProductAvailable(product) ? MAX_NON_PHYSICAL_ORDER_QTY : 0;
  }
  if (shade) {
    return Math.max(0, Number(shade.stock) || 0);
  }
  return Math.max(0, Number(product.stock) || 0);
}

/**
 * Maps admin-only supplier fulfillment status to the neutral public catalogAvailability field.
 */
export function mapSupplierStatusToCatalogAvailability(
  supplierStatus?: SupplierAvailabilityStatus
): CatalogAvailability {
  return supplierStatus === 'disponible' ? 'available' : 'unavailable';
}

/**
 * Resolves the admin provenance of an order line item using its immutable order-time snapshot.
 * Legacy orders without `fulfillmentType` default to `'nuestro_stock'`.
 */
export function resolveOrderItemSource(item: OrderItem): ProductSource {
  return item.fulfillmentType === 'catalog' ? 'la_cosmetics' : 'nuestro_stock';
}
