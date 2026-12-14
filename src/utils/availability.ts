import {
  Product,
  ProductShade,
  OrderItem,
  CatalogAvailability,
  CommercialAvailability,
  ProductSource,
  SupplierAvailabilityStatus,
} from '../types/store';

/** Generous per-line quantity allowance when an item is available without counted physical stock */
export const MAX_NON_PHYSICAL_ORDER_QTY = 999;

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
 * Used for Schema.org structured data without revealing internal provenance.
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
