import {
  FIRESTORE_BASE,
  FIRESTORE_DATABASE_ID,
  FIRESTORE_PROJECT_ID,
  decodeFirestoreValue,
  type FirestoreDocument,
} from './catalogCore.js';
import {
  type CouponDiscountType,
  type PricingDiscountDescriptor,
} from './pricing.js';
import {
  getServiceAccountAuthHeader,
  isServiceAccountConfigured,
} from './serviceAccount.js';

export const COUPON_CODE_REGEX = /^[A-Z0-9-]{3,32}$/;

export interface PublicCouponTerms extends PricingDiscountDescriptor {
  kind: 'coupon';
  code: string;
  type: CouponDiscountType;
  value: number;
  minSubtotal: number;
  expiresAt?: string;
}

export interface ServerValidatedCouponResult {
  ok: true;
  coupon: PublicCouponTerms;
  docName: string;
  updateTime?: string;
  usedCount: number;
  maxUses?: number;
}

export interface ServerInvalidCouponResult {
  ok: false;
  status: number;
  errorCode: string;
  error: string;
}

export type ServerCouponLookupResult = ServerValidatedCouponResult | ServerInvalidCouponResult;

export function isCouponValidationFailure(
  result: ServerCouponLookupResult
): result is ServerInvalidCouponResult {
  return result.ok === false;
}

export function normalizeCouponCode(raw: unknown): string {
  return String(raw ?? '').trim().toUpperCase();
}

export function isValidCouponCodeFormat(code: string): boolean {
  return COUPON_CODE_REGEX.test(code);
}

function formatCopCompact(value: number): string {
  return `$${Math.round(value).toLocaleString('es-CO')}`;
}

/**
 * Fetches and validates a coupon document from Firestore using the server's
 * service-account IAM credentials so `coupons` remains strictly private.
 */
export async function fetchAndValidateCouponServer(
  rawCode: unknown,
  subtotal: number,
  nowMs: number = Date.now()
): Promise<ServerCouponLookupResult> {
  const code = normalizeCouponCode(rawCode);
  if (!isValidCouponCodeFormat(code)) {
    return {
      ok: false,
      status: 400,
      errorCode: 'invalid-coupon-format',
      error: 'Cupón no válido',
    };
  }

  if (!isServiceAccountConfigured()) {
    return {
      ok: false,
      status: 503,
      errorCode: 'coupons-unavailable',
      error: 'Cupones no disponibles por ahora',
    };
  }

  let authHeader: Record<string, string>;
  try {
    authHeader = await getServiceAccountAuthHeader();
  } catch {
    return {
      ok: false,
      status: 503,
      errorCode: 'coupons-auth-error',
      error: 'Cupones no disponibles por ahora',
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  let doc: FirestoreDocument;
  try {
    const res = await fetch(`${FIRESTORE_BASE}/coupons/${encodeURIComponent(code)}`, {
      method: 'GET',
      headers: { Accept: 'application/json', ...authHeader },
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (res.status === 404) {
      return {
        ok: false,
        status: 404,
        errorCode: 'coupon-not-found',
        error: 'Cupón no válido',
      };
    }
    if (!res.ok) {
      return {
        ok: false,
        status: 503,
        errorCode: 'coupon-fetch-failed',
        error: 'No pudimos validar tu cupón en este momento',
      };
    }
    doc = (await res.json()) as FirestoreDocument;
  } catch {
    clearTimeout(timer);
    return {
      ok: false,
      status: 503,
      errorCode: 'coupon-network-error',
      error: 'No pudimos validar tu cupón en este momento',
    };
  }

  const fields = doc?.fields || {};
  const decoded: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(fields)) {
    decoded[k] = decodeFirestoreValue(v);
  }

  const active = decoded.active === true;
  if (!active) {
    return {
      ok: false,
      status: 400,
      errorCode: 'coupon-inactive',
      error: 'Cupón no válido',
    };
  }

  const type = String(decoded.type || '');
  if (type !== 'percent' && type !== 'fixed' && type !== 'free_shipping') {
    return {
      ok: false,
      status: 400,
      errorCode: 'coupon-invalid-type',
      error: 'Cupón no válido',
    };
  }

  const value = Number(decoded.value);
  if (
    !Number.isFinite(value) ||
    (type === 'percent' && (value < 1 || value > 90)) ||
    (type === 'fixed' && (value < 1 || value > 10000000)) ||
    (type === 'free_shipping' && value !== 0)
  ) {
    return {
      ok: false,
      status: 400,
      errorCode: 'coupon-invalid-value',
      error: 'Cupón no válido',
    };
  }

  const startsAt = typeof decoded.startsAt === 'string' ? decoded.startsAt.trim() : '';
  if (startsAt) {
    const startMs = Date.parse(startsAt);
    if (Number.isFinite(startMs) && nowMs < startMs) {
      return {
        ok: false,
        status: 400,
        errorCode: 'coupon-not-started',
        error: 'Cupón aún no disponible',
      };
    }
  }

  const expiresAt = typeof decoded.expiresAt === 'string' ? decoded.expiresAt.trim() : '';
  if (expiresAt) {
    const expMs = Date.parse(expiresAt);
    if (Number.isFinite(expMs) && nowMs > expMs) {
      return {
        ok: false,
        status: 400,
        errorCode: 'coupon-expired',
        error: 'Cupón vencido',
      };
    }
  }

  const usedCountRaw = Number(decoded.usedCount);
  const usedCount = Number.isFinite(usedCountRaw) && usedCountRaw >= 0 ? Math.floor(usedCountRaw) : 0;
  const maxUsesRaw = decoded.maxUses !== undefined && decoded.maxUses !== null ? Number(decoded.maxUses) : NaN;
  const maxUses =
    Number.isFinite(maxUsesRaw) && maxUsesRaw >= 1 ? Math.floor(maxUsesRaw) : undefined;

  if (maxUses !== undefined && usedCount >= maxUses) {
    return {
      ok: false,
      status: 409,
      errorCode: 'coupon-exhausted',
      error: 'Cupón agotado',
    };
  }

  const minSubtotalRaw = Number(decoded.minSubtotal);
  const minSubtotal =
    Number.isFinite(minSubtotalRaw) && minSubtotalRaw > 0 ? Math.round(minSubtotalRaw) : 0;
  const safeSubtotal = Number.isFinite(subtotal) && subtotal > 0 ? Math.round(subtotal) : 0;

  if (minSubtotal > 0 && safeSubtotal < minSubtotal) {
    const missing = minSubtotal - safeSubtotal;
    return {
      ok: false,
      status: 400,
      errorCode: 'coupon-min-subtotal',
      error: `Te faltan ${formatCopCompact(missing)} para usar este cupón`,
    };
  }

  const docName =
    doc.name ||
    `projects/${FIRESTORE_PROJECT_ID}/databases/${FIRESTORE_DATABASE_ID}/documents/coupons/${code}`;

  return {
    ok: true,
    coupon: {
      kind: 'coupon',
      code,
      type,
      value: Math.round(value),
      minSubtotal,
      ...(expiresAt ? { expiresAt } : {}),
    },
    docName,
    updateTime: doc.updateTime,
    usedCount,
    maxUses,
  };
}
