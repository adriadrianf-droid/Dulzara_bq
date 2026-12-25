import crypto from 'node:crypto';

export interface IntegrityOrderShadeLike {
  id?: string;
  name?: string;
  colorHex?: string;
  finish?: string;
}

export interface IntegrityOrderItemLike {
  productId?: string;
  name?: string;
  price?: number;
  quantity?: number;
  variantType?: string;
  fulfillmentType?: string;
  selectedShade?: IntegrityOrderShadeLike;
}

export interface IntegrityOrderCustomerLike {
  fullName?: string;
  phone?: string;
  department?: string;
  city?: string;
  address?: string;
  neighborhood?: string;
}

export interface IntegrityOrderLike {
  id?: string;
  subtotal?: number;
  couponCode?: string;
  discount?: number;
  shippingCost?: number;
  total?: number;
  verificationStatus?: string;
  integrityTag?: string;
  customer?: IntegrityOrderCustomerLike;
  items?: IntegrityOrderItemLike[];
}

export type OrderIntegrityVerificationReason =
  | 'valid'
  | 'secret_not_configured'
  | 'missing_tag'
  | 'invalid_format'
  | 'invalid_signature';

export interface OrderIntegrityVerificationResult {
  verified: boolean;
  status: 'verified' | 'pending_manual_review' | 'tampered';
  reason: OrderIntegrityVerificationReason;
}

/**
 * Reads the private server-only HMAC signing secret (`ORDER_INTEGRITY_SECRET` exclusively).
 * Strictly independent of `ORDER_BACKUP_WEBHOOK_SECRET` and never exposed to client bundles.
 */
export function getOrderIntegritySecret(): string {
  return String(process.env.ORDER_INTEGRITY_SECRET || '').trim();
}

export function isOrderIntegritySecretConfigured(): boolean {
  return getOrderIntegritySecret().length > 0;
}

function normStr(val: unknown): string {
  return String(val ?? '').trim();
}

function normNum(val: unknown): number {
  const n = Number(val);
  return Number.isFinite(n) ? Math.round(n) : 0;
}

/**
 * Deterministic canonical JSON payload covering ALL commercial & delivery fields:
 * orderId, items (productId, variantType, shade id/name, quantity, unit price, fulfillmentType),
 * subtotal, optional couponCode/discount (omitted when absent to preserve backwards compatibility
 * with existing v2 signed orders), shippingCost, total, and customer delivery details.
 */
export function buildCanonicalOrderSigningPayload(order: IntegrityOrderLike): string {
  const items = Array.isArray(order.items) ? order.items : [];
  const normalizedItems = items.map((it) => ({
    productId: normStr(it?.productId),
    variantType: normStr(it?.variantType || 'tono'),
    shadeId: normStr(it?.selectedShade?.id),
    shadeName: normStr(it?.selectedShade?.name),
    quantity: normNum(it?.quantity),
    price: normNum(it?.price),
    fulfillmentType: normStr(it?.fulfillmentType || 'stock'),
  }));

  const customer = order.customer || {};
  const couponCode = normStr(order.couponCode);
  const discount = normNum(order.discount);
  const includeCouponFields = Boolean(couponCode) || discount > 0;

  const payload = {
    v: 2,
    id: normStr(order.id),
    subtotal: normNum(order.subtotal),
    ...(includeCouponFields ? { couponCode, discount } : {}),
    shippingCost: normNum(order.shippingCost),
    total: normNum(order.total),
    customer: {
      fullName: normStr(customer.fullName),
      phone: normStr(customer.phone),
      department: normStr(customer.department),
      city: normStr(customer.city),
      address: normStr(customer.address),
      neighborhood: normStr(customer.neighborhood),
    },
    items: normalizedItems,
  };

  return JSON.stringify(payload);
}

/**
 * Computes a server-only HMAC-SHA256 tag over the complete canonical order payload.
 * Returns `undefined` when no server signing secret is configured.
 */
export function signOrderIntegrity(
  order: IntegrityOrderLike,
  secretOverride?: string
): string | undefined {
  const secret = secretOverride !== undefined ? secretOverride.trim() : getOrderIntegritySecret();
  if (!secret) return undefined;
  const canonical = buildCanonicalOrderSigningPayload(order);
  const digest = crypto.createHmac('sha256', secret).update(canonical).digest('hex');
  return `v2:${digest}`;
}

/**
 * Verifies an order's `integrityTag` on the server using constant-time comparison.
 * Never trusts client-declared `verificationStatus` without valid HMAC verification.
 */
export function verifyOrderIntegrity(
  order: IntegrityOrderLike,
  secretOverride?: string
): OrderIntegrityVerificationResult {
  const secret = secretOverride !== undefined ? secretOverride.trim() : getOrderIntegritySecret();
  if (!secret) {
    return {
      verified: false,
      status: 'pending_manual_review',
      reason: 'secret_not_configured',
    };
  }

  const tag = normStr(order.integrityTag);
  if (!tag) {
    return {
      verified: false,
      status: 'pending_manual_review',
      reason: 'missing_tag',
    };
  }

  if (!tag.startsWith('v2:') || tag.length !== 67) {
    return {
      verified: false,
      status: 'tampered',
      reason: 'invalid_format',
    };
  }

  const expected = signOrderIntegrity(order, secret);
  if (!expected) {
    return {
      verified: false,
      status: 'pending_manual_review',
      reason: 'secret_not_configured',
    };
  }

  const actualBuf = Buffer.from(tag, 'utf8');
  const expectedBuf = Buffer.from(expected, 'utf8');
  if (actualBuf.length !== expectedBuf.length) {
    return {
      verified: false,
      status: 'tampered',
      reason: 'invalid_signature',
    };
  }

  const matches = crypto.timingSafeEqual(actualBuf, expectedBuf);
  if (!matches) {
    return {
      verified: false,
      status: 'tampered',
      reason: 'invalid_signature',
    };
  }

  return {
    verified: true,
    status: 'verified',
    reason: 'valid',
  };
}
