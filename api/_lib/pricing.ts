/**
 * Shared integer-COP pricing engine used by both the storefront (Vite/React)
 * and serverless API endpoints (Vercel NodeNext ESM).
 * Pure module with zero external dependencies.
 */

export interface PricingSettingsLike {
  freeShippingThreshold?: unknown;
  standardShippingCost?: unknown;
  barranquillaShippingCost?: unknown;
  soledadShippingCost?: unknown;
}

export type DiscountKind = 'coupon' | 'loyalty_redemption';
export type CouponDiscountType = 'percent' | 'fixed' | 'free_shipping';

export interface PricingDiscountDescriptor {
  kind?: DiscountKind;
  code?: string;
  type: CouponDiscountType;
  value: number;
  minSubtotal?: number;
}

export interface OrderPricingInput {
  subtotal: number;
  city: string;
  settings?: PricingSettingsLike | null;
  coupon?: PricingDiscountDescriptor | null;
}

export interface OrderPricingResult {
  subtotal: number;
  discount: number;
  merchandiseNet: number;
  shippingCost: number;
  total: number;
  freeShippingThreshold: number;
  freeShippingRemaining: number;
  qualifiesFreeShipping: boolean;
  freeShippingByCoupon: boolean;
  couponApplied: boolean;
  couponMinSubtotalRemaining: number;
}

export function resolveFreeShippingThreshold(settings?: PricingSettingsLike | null): number {
  const freeThresholdRaw =
    settings && settings.freeShippingThreshold !== undefined && settings.freeShippingThreshold !== null
      ? Number(settings.freeShippingThreshold)
      : NaN;
  return Number.isFinite(freeThresholdRaw) && freeThresholdRaw >= 0
    ? Math.round(freeThresholdRaw)
    : 90000;
}

/**
 * Exact parity with legacy `computeShippingCostServer` in `api/orders.ts`,
 * evaluated on `merchandiseNet` (subtotal minus discount).
 */
export function computeShippingCost(
  settings: PricingSettingsLike | null | undefined,
  city: string,
  merchandiseNet: number
): number {
  const freeThreshold = resolveFreeShippingThreshold(settings);
  if (merchandiseNet >= freeThreshold) return 0;

  const normCity = String(city || '').trim().toLowerCase();
  const baseStandardRaw =
    settings && settings.standardShippingCost !== undefined && settings.standardShippingCost !== null
      ? Number(settings.standardShippingCost)
      : NaN;
  const fallbackRate =
    Number.isFinite(baseStandardRaw) && baseStandardRaw >= 0 ? Math.round(baseStandardRaw) : 10000;

  if (normCity === 'soledad') {
    const solRaw =
      settings && settings.soledadShippingCost !== undefined && settings.soledadShippingCost !== null
        ? Number(settings.soledadShippingCost)
        : NaN;
    return Number.isFinite(solRaw) && solRaw >= 0 ? Math.round(solRaw) : fallbackRate;
  }

  const bqRaw =
    settings && settings.barranquillaShippingCost !== undefined && settings.barranquillaShippingCost !== null
      ? Number(settings.barranquillaShippingCost)
      : NaN;
  return Number.isFinite(bqRaw) && bqRaw >= 0 ? Math.round(bqRaw) : fallbackRate;
}

export function computeDiscount(
  coupon: PricingDiscountDescriptor | null | undefined,
  subtotal: number
): number {
  const safeSubtotal = Number.isFinite(subtotal) && subtotal > 0 ? Math.round(subtotal) : 0;
  if (!coupon || safeSubtotal <= 0) return 0;

  const minSub =
    typeof coupon.minSubtotal === 'number' && Number.isFinite(coupon.minSubtotal) && coupon.minSubtotal > 0
      ? Math.round(coupon.minSubtotal)
      : 0;
  if (safeSubtotal < minSub) return 0;

  if (coupon.type === 'free_shipping') {
    return 0;
  }

  if (coupon.type === 'percent') {
    const pct = Number(coupon.value);
    if (!Number.isFinite(pct) || pct <= 0) return 0;
    const clampedPct = Math.min(100, pct);
    return Math.min(safeSubtotal, Math.floor((safeSubtotal * clampedPct) / 100));
  }

  if (coupon.type === 'fixed') {
    const fixedVal = Number(coupon.value);
    if (!Number.isFinite(fixedVal) || fixedVal <= 0) return 0;
    return Math.min(safeSubtotal, Math.round(fixedVal));
  }

  return 0;
}

export function computeOrderPricing(input: OrderPricingInput): OrderPricingResult {
  const subtotal = Number.isFinite(input.subtotal) && input.subtotal > 0 ? Math.round(input.subtotal) : 0;
  const freeShippingThreshold = resolveFreeShippingThreshold(input.settings);

  const coupon = input.coupon || null;
  const minSub =
    coupon && typeof coupon.minSubtotal === 'number' && Number.isFinite(coupon.minSubtotal) && coupon.minSubtotal > 0
      ? Math.round(coupon.minSubtotal)
      : 0;
  const couponMinSubtotalRemaining = coupon && subtotal < minSub ? minSub - subtotal : 0;
  const couponApplied = Boolean(coupon && subtotal > 0 && couponMinSubtotalRemaining === 0);

  const discount = couponApplied ? computeDiscount(coupon, subtotal) : 0;
  const merchandiseNet = Math.max(0, subtotal - discount);
  const freeShippingByCoupon = Boolean(couponApplied && coupon?.type === 'free_shipping');

  const shippingCost =
    subtotal <= 0
      ? 0
      : freeShippingByCoupon
      ? 0
      : computeShippingCost(input.settings, input.city, merchandiseNet);

  const qualifiesFreeShipping =
    freeShippingByCoupon || (subtotal > 0 && merchandiseNet >= freeShippingThreshold) || freeShippingThreshold === 0;
  const freeShippingRemaining = qualifiesFreeShipping
    ? 0
    : Math.max(0, freeShippingThreshold - merchandiseNet);
  const total = merchandiseNet + shippingCost;

  return {
    subtotal,
    discount,
    merchandiseNet,
    shippingCost,
    total,
    freeShippingThreshold,
    freeShippingRemaining,
    qualifiesFreeShipping,
    freeShippingByCoupon,
    couponApplied,
    couponMinSubtotalRemaining,
  };
}
