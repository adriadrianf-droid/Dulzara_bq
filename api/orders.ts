import crypto from 'node:crypto';
import {
  FIRESTORE_BASE,
  FIRESTORE_DATABASE_ID,
  FIRESTORE_PROJECT_ID,
  type FirestoreValue,
  loadServerCatalog,
  resolveAllowedCorsOrigin,
} from './_lib/catalogCore.js';
import {
  isOrderIntegritySecretConfigured,
  signOrderIntegrity,
} from './_lib/orderIntegrity.js';
import {
  fetchAndValidateCouponServer,
  isCouponValidationFailure,
  normalizeCouponCode,
  type ServerValidatedCouponResult,
} from './_lib/coupons.js';
import { computeOrderPricing } from './_lib/pricing.js';
import {
  getServerAuthMode,
  getServiceAccountAuthHeader,
  isServiceAccountConfigured,
} from './_lib/serviceAccount.js';

interface ApiRequestLike {
  method?: string;
  url?: string;
  query?: Record<string, string | string[] | undefined>;
  headers?: Record<string, string | string[] | undefined>;
  body?: unknown;
  socket?: { remoteAddress?: string };
}

interface ApiResponseLike {
  status: (code: number) => ApiResponseLike;
  setHeader: (name: string, value: string) => void;
  send: (body: string) => void;
}

interface IncomingOrderItem {
  productId?: string;
  quantity?: number;
  selectedShade?: {
    id?: string;
    name?: string;
    colorHex?: string;
    finish?: string;
  };
}

export interface OrderAttributionData {
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  utmContent?: string;
  hasTtclid?: boolean;
  hasFbclid?: boolean;
  landingSlug?: string;
}

interface IncomingOrderBody {
  orderId?: string;
  honeypot?: string;
  _hp?: string;
  couponCode?: string;
  attribution?: Record<string, unknown>;
  customer?: {
    fullName?: string;
    phone?: string;
    department?: string;
    city?: string;
    address?: string;
    neighborhood?: string;
    notes?: string;
  };
  items?: IncomingOrderItem[];
  createdAt?: string;
  clientQuotedSubtotal?: number;
  clientQuotedTotal?: number;
}

interface ValidatedOrderItem {
  productId: string;
  name: string;
  price: number;
  quantity: number;
  imageUrl: string;
  variantType: 'tono' | 'aroma' | 'estilo';
  selectedShade?: {
    id: string;
    name: string;
    colorHex: string;
    finish?: string;
  };
  fulfillmentType: 'stock' | 'catalog';
}

export type OrderVerificationStatus =
  | 'server_verified'
  | 'backup_verified'
  | 'pending_manual_review'
  | 'unverified_client_fallback';

export type OrderApiErrorKind = 'quota' | 'rate_limited' | 'transient' | 'permanent';

interface ValidatedOrderDocument {
  id: string;
  customer: {
    fullName: string;
    phone: string;
    department: string;
    city: string;
    address: string;
    neighborhood: string;
    notes?: string;
  };
  items: ValidatedOrderItem[];
  subtotal: number;
  couponCode?: string;
  discount?: number;
  shippingCost: number;
  total: number;
  status: 'pendiente';
  stockDeducted: false;
  statusNotes: string;
  whatsappSent: false;
  createdAt: string;
  updatedAt: string;
  verificationStatus?: OrderVerificationStatus;
  priceMismatch?: boolean;
  clientQuotedTotal?: number;
  integrityTag?: string;
  attribution?: OrderAttributionData;
}

// Per-instance sliding-window rate limiter & idempotency cache (zero external DB cost)
const ipWindowMap = new Map<string, number[]>();
const recentOrderIds = new Map<string, { createdAt: number; persisted: boolean }>();
const recentFingerprints = new Map<string, { orderId: string; createdAt: number }>();

const RATE_WINDOW_MS = 10 * 60 * 1000; // 10 minutes
const MAX_ORDERS_PER_WINDOW = 8;
const BURST_WINDOW_MS = 15 * 1000; // 15 seconds
const MAX_ORDERS_PER_BURST = 2;
const MAX_BODY_BYTES = 256 * 1024; // 256 KiB request guard
const MAX_ORDER_ITEMS = 100; // Reasonable retail line ceiling (blocks bot cart flooding)
const MAX_QTY_PER_ITEM = 50; // Reasonable per-item retail quantity cap
const MAX_TOTAL_UNITS_PER_ORDER = 200; // Reasonable total units cap per order
const FIRESTORE_SAFE_DOC_BYTES = 850 * 1024; // Safe ceiling under Firestore 1 MiB limit

function getHeader(
  headers: Record<string, string | string[] | undefined> | undefined,
  name: string
): string {
  if (!headers) return '';
  const val = headers[name] ?? headers[name.toLowerCase()];
  if (Array.isArray(val)) return val[0] || '';
  return val || '';
}

function getClientIp(req: ApiRequestLike): string {
  const fwd = getHeader(req.headers, 'x-forwarded-for');
  if (fwd) {
    const first = fwd.split(',')[0]?.trim();
    if (first) return first;
  }
  const realIp = getHeader(req.headers, 'x-real-ip');
  if (realIp) return realIp.trim();
  return req.socket?.remoteAddress || 'unknown';
}

function checkRateLimit(ip: string): { allowed: boolean; retryAfterSec?: number } {
  const now = Date.now();
  const timestamps = (ipWindowMap.get(ip) || []).filter((ts) => now - ts < RATE_WINDOW_MS);

  const recentBurst = timestamps.filter((ts) => now - ts < BURST_WINDOW_MS);
  if (recentBurst.length >= MAX_ORDERS_PER_BURST) {
    ipWindowMap.set(ip, timestamps);
    return { allowed: false, retryAfterSec: 15 };
  }

  if (timestamps.length >= MAX_ORDERS_PER_WINDOW) {
    ipWindowMap.set(ip, timestamps);
    const oldest = timestamps[0] || now;
    return {
      allowed: false,
      retryAfterSec: Math.max(10, Math.ceil((RATE_WINDOW_MS - (now - oldest)) / 1000)),
    };
  }

  timestamps.push(now);
  ipWindowMap.set(ip, timestamps);

  // Periodic cleanup to keep memory bounded
  if (ipWindowMap.size > 2000) {
    for (const [key, list] of ipWindowMap.entries()) {
      const fresh = list.filter((ts) => now - ts < RATE_WINDOW_MS);
      if (fresh.length === 0) ipWindowMap.delete(key);
      else ipWindowMap.set(key, fresh);
    }
  }

  return { allowed: true };
}

function sanitizeImageUrl(raw: unknown): string {
  const str = String(raw || '').trim();
  if (!str) return '';
  // Never store Base64 images in invoices
  if (/^data:/i.test(str)) return '';
  if (!/^https?:\/\//i.test(str) && !str.startsWith('/')) return '';
  return str.slice(0, 1000);
}

function formatCopCompact(value: number): string {
  return `$${Math.round(value).toLocaleString('es-CO')}`;
}

function encodeFirestoreValue(val: unknown): FirestoreValue {
  if (val === null) return { nullValue: null };
  if (typeof val === 'string') return { stringValue: val };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    if (Number.isInteger(val)) return { integerValue: String(val) };
    return { doubleValue: val };
  }
  if (Array.isArray(val)) {
    return { arrayValue: { values: val.map((item) => encodeFirestoreValue(item)) } };
  }
  if (typeof val === 'object') {
    const fields: Record<string, FirestoreValue> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) {
        fields[k] = encodeFirestoreValue(v);
      }
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

function isProductAvailableServer(product: Record<string, unknown>): boolean {
  const availability = String(product.catalogAvailability || '').trim();
  if (availability === 'unavailable') return false;
  const shades = Array.isArray(product.shades)
    ? (product.shades as Array<Record<string, unknown>>)
    : [];
  if (shades.length > 0) {
    if (availability === 'available') {
      return shades.some((s) => s && s.available !== false);
    }
    return shades.some((s) => s && Number(s.stock || 0) > 0);
  }
  if (availability === 'available') return true;
  return Number(product.stock || 0) > 0;
}

function isShadeAvailableServer(
  product: Record<string, unknown>,
  shade: Record<string, unknown>
): boolean {
  const availability = String(product.catalogAvailability || '').trim();
  if (availability === 'unavailable') return false;
  if (availability === 'available') return shade.available !== false;
  return Number(shade.stock || 0) > 0;
}

function sanitizeOrderAttribution(raw: unknown): OrderAttributionData | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const src = raw as Record<string, unknown>;
  const cleanStr = (val: unknown): string | undefined => {
    if (typeof val !== 'string') return undefined;
    const trimmed = val.trim().slice(0, 100);
    return trimmed ? trimmed : undefined;
  };
  const utmSource = cleanStr(src.utmSource ?? src.utm_source);
  const utmMedium = cleanStr(src.utmMedium ?? src.utm_medium);
  const utmCampaign = cleanStr(src.utmCampaign ?? src.utm_campaign);
  const utmContent = cleanStr(src.utmContent ?? src.utm_content);
  const landingSlug = cleanStr(src.landingSlug ?? src.landing_slug);
  const hasTtclid = typeof src.hasTtclid === 'boolean' ? src.hasTtclid : undefined;
  const hasFbclid = typeof src.hasFbclid === 'boolean' ? src.hasFbclid : undefined;

  const out: OrderAttributionData = {
    ...(utmSource ? { utmSource } : {}),
    ...(utmMedium ? { utmMedium } : {}),
    ...(utmCampaign ? { utmCampaign } : {}),
    ...(utmContent ? { utmContent } : {}),
    ...(hasTtclid !== undefined ? { hasTtclid } : {}),
    ...(hasFbclid !== undefined ? { hasFbclid } : {}),
    ...(landingSlug ? { landingSlug } : {}),
  };
  return Object.keys(out).length > 0 ? out : undefined;
}

function computeOptionalIntegrityTag(order: ValidatedOrderDocument): string | undefined {
  return signOrderIntegrity(order);
}

function buildLegacyCompatibleOrderPayload(order: ValidatedOrderDocument): Record<string, unknown> {
  const {
    verificationStatus: _vs,
    priceMismatch: _pm,
    clientQuotedTotal: _cqt,
    integrityTag: _it,
    couponCode: _cc,
    discount: _disc,
    attribution: _attr,
    ...core
  } = order;
  return core;
}

interface CouponCommitSpec {
  docName: string;
  updateTime?: string;
}

async function sendFirestoreCreate(
  orderId: string,
  payload: Record<string, unknown>,
  options?: { withServerTimestamp?: boolean; couponCommit?: CouponCommitSpec }
): Promise<{
  ok: boolean;
  deduplicated?: boolean;
  preconditionFailed?: boolean;
  status: number;
  errorKind?: OrderApiErrorKind;
  errorCode?: string;
  writeMode?: 'service_account' | 'public_rest';
}> {
  const fields: Record<string, FirestoreValue> = {};
  for (const [k, v] of Object.entries(payload)) {
    if (v !== undefined) {
      fields[k] = encodeFirestoreValue(v);
    }
  }

  let authHeader: Record<string, string> = {};
  try {
    authHeader = await getServiceAccountAuthHeader();
  } catch {
    return {
      ok: false,
      status: 503,
      errorKind: 'transient',
      errorCode: 'service-account-auth-error',
      writeMode: 'service_account',
    };
  }
  const writeMode: 'service_account' | 'public_rest' = authHeader.Authorization
    ? 'service_account'
    : 'public_rest';

  const useServerTimestampCommit = Boolean(options?.withServerTimestamp);
  const couponCommit = options?.couponCommit;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    // Use atomic Firestore REST :commit with currentDocument.exists=false + REQUEST_TIME transform
    // so new orders receive an authoritative Firestore serverUpdatedAt timestamp (clock-skew immune)
    // and coupon usage increments atomically in the exact same commit.
    const url = useServerTimestampCommit
      ? `${FIRESTORE_BASE}:commit`
      : `${FIRESTORE_BASE}/orders?documentId=${encodeURIComponent(orderId)}`;

    const writes: Record<string, unknown>[] = [
      {
        update: {
          name: `projects/${FIRESTORE_PROJECT_ID}/databases/${FIRESTORE_DATABASE_ID}/documents/orders/${orderId}`,
          fields,
        },
        currentDocument: { exists: false },
        updateTransforms: [
          {
            fieldPath: 'serverUpdatedAt',
            setToServerValue: 'REQUEST_TIME',
          },
        ],
      },
    ];

    if (useServerTimestampCommit && couponCommit) {
      writes.push({
        update: {
          name: couponCommit.docName,
          fields: {},
        },
        updateMask: { fieldPaths: [] },
        currentDocument: couponCommit.updateTime
          ? { updateTime: couponCommit.updateTime }
          : { exists: true },
        updateTransforms: [
          {
            fieldPath: 'usedCount',
            increment: { integerValue: '1' },
          },
        ],
      });
    }

    const bodyObj = useServerTimestampCommit ? { writes } : { fields };

    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeader },
      body: JSON.stringify(bodyObj),
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (res.ok) {
      return { ok: true, status: 200, writeMode };
    }
    if (res.status === 429) {
      return {
        ok: false,
        status: 429,
        errorKind: 'quota',
        errorCode: 'resource-exhausted',
        writeMode,
      };
    }

    let bodyText = '';
    try {
      bodyText = await res.text();
    } catch {
      bodyText = '';
    }
    const lowerBody = bodyText.toLowerCase();

    if (
      couponCommit &&
      (res.status === 412 ||
        lowerBody.includes('failed_precondition') ||
        lowerBody.includes('precondition'))
    ) {
      return {
        ok: false,
        preconditionFailed: true,
        status: res.status,
        errorKind: 'transient',
        errorCode: 'coupon-precondition-failed',
        writeMode,
      };
    }

    if (res.status === 409 || lowerBody.includes('already_exists') || lowerBody.includes('already exists')) {
      return { ok: true, deduplicated: true, status: 409, writeMode };
    }
    if (
      lowerBody.includes('resource_exhausted') ||
      lowerBody.includes('quota') ||
      lowerBody.includes('exhausted')
    ) {
      return {
        ok: false,
        status: res.status,
        errorKind: 'quota',
        errorCode: 'resource-exhausted',
        writeMode,
      };
    }

    if (res.status === 400 || res.status === 403) {
      return {
        ok: false,
        status: res.status,
        errorKind: 'permanent',
        errorCode: res.status === 403 ? 'permission-denied' : 'invalid-argument',
        writeMode,
      };
    }
    return {
      ok: false,
      status: res.status,
      errorKind: 'transient',
      errorCode: `http-${res.status}`,
      writeMode,
    };
  } catch {
    clearTimeout(timer);
    return { ok: false, status: 0, errorKind: 'transient', errorCode: 'network-error', writeMode };
  }
}

async function persistOrderToFirestoreRest(
  order: ValidatedOrderDocument,
  couponCommit?: CouponCommitSpec
): Promise<{
  ok: boolean;
  deduplicated?: boolean;
  preconditionFailed?: boolean;
  status: number;
  errorKind?: OrderApiErrorKind;
  errorCode?: string;
  writeMode?: 'service_account' | 'public_rest';
}> {
  const first = await sendFirestoreCreate(
    order.id,
    order as unknown as Record<string, unknown>,
    { withServerTimestamp: true, couponCommit }
  );
  if (first.ok || first.preconditionFailed) return first;

  // Backwards-compatibility bridge: only for public_rest mode without coupons if older deployed
  // firestore.rules reject newly added optional audit keys with HTTP 403.
  if (first.status === 403 && first.writeMode !== 'service_account' && !couponCommit) {
    const legacy = await sendFirestoreCreate(
      order.id,
      buildLegacyCompatibleOrderPayload(order),
      { withServerTimestamp: false }
    );
    return legacy;
  }

  return first;
}

function isAllowedWebhookUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    // Never allow localhost / private networks / SSRF targets
    if (
      host === 'localhost' ||
      host.startsWith('127.') ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
      host === '::1'
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Optional Firestore-independent remote order backup receiver.
 * Strictly opt-in via private server env vars (ORDER_BACKUP_WEBHOOK_URL + ORDER_BACKUP_WEBHOOK_SECRET).
 * Never sends PII to Telegram, Google Sheets, or any third party unless explicitly configured by owner.
 */
async function forwardToConfiguredRemoteBackup(
  order: ValidatedOrderDocument,
  meta: { firestorePersisted: boolean; verificationStatus: OrderVerificationStatus }
): Promise<{ sent: boolean; configured: boolean }> {
  const url = String(process.env.ORDER_BACKUP_WEBHOOK_URL || '').trim();
  const secret = String(process.env.ORDER_BACKUP_WEBHOOK_SECRET || '').trim();
  if (!url || !isAllowedWebhookUrl(url)) {
    return { sent: false, configured: false };
  }

  const payloadStr = JSON.stringify({
    event: 'dulzara.order.intake',
    receivedAt: new Date().toISOString(),
    firestorePersisted: meta.firestorePersisted,
    verificationStatus: meta.verificationStatus,
    order,
  });

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Dulzara-Order-Id': order.id,
  };
  if (secret) {
    const sig = crypto.createHmac('sha256', secret).update(payloadStr).digest('hex');
    headers['X-Dulzara-Signature'] = `sha256=${sig}`;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4500);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers,
      body: payloadStr,
      signal: controller.signal,
    });
    clearTimeout(timer);
    return { sent: res.ok, configured: true };
  } catch {
    clearTimeout(timer);
    return { sent: false, configured: true };
  }
}

export function resetOrderIntakeStateForTesting(): void {
  ipWindowMap.clear();
  recentOrderIds.clear();
  recentFingerprints.clear();
}

export default async function handler(req: ApiRequestLike, res: ApiResponseLike) {
  const origin = resolveAllowedCorsOrigin(getHeader(req.headers, 'origin'));
  if (origin) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Cache-Control', 'no-store, max-age=0');

  if (req.method === 'OPTIONS') {
    res.status(204).send('');
    return;
  }

  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  if (req.method === 'GET') {
    const healthParam = Array.isArray(req.query?.health)
      ? req.query?.health[0]
      : req.query?.health;
    let isHealthCheck = healthParam === '1' || healthParam === 'true';
    if (!isHealthCheck && req.url) {
      try {
        const parsed = new URL(req.url, 'https://dulzara.vercel.app');
        const hp = parsed.searchParams.get('health');
        isHealthCheck = hp === '1' || hp === 'true';
      } catch {
        isHealthCheck = false;
      }
    }
    if (isHealthCheck) {
      res.status(200).send(
        JSON.stringify({
          serviceAccount: isServiceAccountConfigured(),
          authMode: getServerAuthMode(),
        })
      );
      return;
    }
  }

  if (req.method !== 'POST') {
    res.status(405).send(
      JSON.stringify({
        ok: false,
        persisted: false,
        errorKind: 'permanent',
        errorCode: 'method-not-allowed',
        error: 'Method not allowed',
      })
    );
    return;
  }

  // Strict Content-Type validation (blocks form/text/bot POSTs before parsing or touching Firestore)
  const contentType = getHeader(req.headers, 'content-type').toLowerCase();
  if (
    (contentType && !contentType.includes('application/json')) ||
    (!contentType && typeof req.body === 'string')
  ) {
    res.status(415).send(
      JSON.stringify({
        ok: false,
        persisted: false,
        errorKind: 'permanent',
        errorCode: 'unsupported-media-type',
        error: 'Content-Type must be application/json',
      })
    );
    return;
  }

  let body: IncomingOrderBody;
  try {
    if (typeof req.body === 'string') {
      if (Buffer.byteLength(req.body, 'utf8') > MAX_BODY_BYTES) {
        res.status(413).send(
          JSON.stringify({
            ok: false,
            persisted: false,
            errorKind: 'permanent',
            errorCode: 'payload-too-large',
            error: 'Payload too large',
          })
        );
        return;
      }
      body = JSON.parse(req.body) as IncomingOrderBody;
    } else if (req.body && typeof req.body === 'object') {
      const serializedSize = Buffer.byteLength(JSON.stringify(req.body), 'utf8');
      if (serializedSize > MAX_BODY_BYTES) {
        res.status(413).send(
          JSON.stringify({
            ok: false,
            persisted: false,
            errorKind: 'permanent',
            errorCode: 'payload-too-large',
            error: 'Payload too large',
          })
        );
        return;
      }
      body = req.body as IncomingOrderBody;
    } else {
      res.status(400).send(
        JSON.stringify({
          ok: false,
          persisted: false,
          errorKind: 'permanent',
          errorCode: 'invalid-body',
          error: 'Invalid request body',
        })
      );
      return;
    }
  } catch {
    res.status(400).send(
      JSON.stringify({
        ok: false,
        persisted: false,
        errorKind: 'permanent',
        errorCode: 'malformed-json',
        error: 'Malformed JSON body',
      })
    );
    return;
  }

  // Spam honeypot check
  if (
    (typeof body.honeypot === 'string' && body.honeypot.trim().length > 0) ||
    (typeof body._hp === 'string' && body._hp.trim().length > 0)
  ) {
    res.status(400).send(
      JSON.stringify({
        ok: false,
        persisted: false,
        errorKind: 'permanent',
        errorCode: 'invalid-submission',
        error: 'Invalid submission',
      })
    );
    return;
  }

  // Order ID format check
  const orderId = String(body.orderId || '').trim();
  if (!/^[a-zA-Z0-9_-]{6,128}$/.test(orderId)) {
    res.status(400).send(
      JSON.stringify({
        ok: false,
        persisted: false,
        errorKind: 'permanent',
        errorCode: 'invalid-order-id',
        error: 'Invalid orderId format',
      })
    );
    return;
  }

  // Idempotency fast-path for repeated retries of the same orderId
  const seenOrder = recentOrderIds.get(orderId);
  if (seenOrder && seenOrder.persisted && Date.now() - seenOrder.createdAt < 30 * 60 * 1000) {
    res.status(200).send(
      JSON.stringify({
        ok: true,
        orderId,
        persisted: true,
        deduplicated: true,
        remoteBackupSent: false,
      })
    );
    return;
  }

  // Rate limit by client IP
  const clientIp = getClientIp(req);
  const rateCheck = checkRateLimit(clientIp);
  if (!rateCheck.allowed) {
    res.setHeader('Retry-After', String(rateCheck.retryAfterSec || 60));
    res.status(429).send(
      JSON.stringify({
        ok: false,
        orderId,
        persisted: false,
        deduplicated: false,
        remoteBackupSent: false,
        errorKind: 'rate_limited',
        errorCode: 'rate-limited',
        retryAfterSec: rateCheck.retryAfterSec || 60,
        error: 'Demasiadas solicitudes de pedido. Intenta nuevamente en unos momentos.',
      })
    );
    return;
  }

  // Validate customer details
  const rawCustomer = body.customer;
  if (!rawCustomer || typeof rawCustomer !== 'object') {
    res.status(400).send(
      JSON.stringify({
        ok: false,
        orderId,
        persisted: false,
        errorKind: 'permanent',
        errorCode: 'missing-customer',
        error: 'Missing customer information',
      })
    );
    return;
  }
  const fullName = String(rawCustomer.fullName || '').trim().slice(0, 120);
  const phone = String(rawCustomer.phone || '').trim().slice(0, 30);
  const department = String(rawCustomer.department || 'Atlántico').trim().slice(0, 80);
  const city = String(rawCustomer.city || '').trim().slice(0, 80);
  const address = String(rawCustomer.address || '').trim().slice(0, 240);
  const neighborhood = String(rawCustomer.neighborhood || '').trim().slice(0, 120);
  const notes =
    typeof rawCustomer.notes === 'string' ? rawCustomer.notes.trim().slice(0, 500) : '';

  if (
    fullName.length < 2 ||
    phone.replace(/[^0-9]/g, '').length < 7 ||
    !department ||
    !city ||
    !address ||
    !neighborhood
  ) {
    res.status(400).send(
      JSON.stringify({
        ok: false,
        orderId,
        persisted: false,
        errorKind: 'permanent',
        errorCode: 'invalid-customer',
        error: 'Datos de entrega incompletos o inválidos.',
      })
    );
    return;
  }

  if (!Array.isArray(body.items) || body.items.length === 0) {
    res.status(400).send(
      JSON.stringify({
        ok: false,
        orderId,
        persisted: false,
        errorKind: 'permanent',
        errorCode: 'empty-cart',
        error: 'El carrito está vacío.',
      })
    );
    return;
  }

  if (body.items.length > MAX_ORDER_ITEMS) {
    res.status(400).send(
      JSON.stringify({
        ok: false,
        orderId,
        persisted: false,
        errorKind: 'permanent',
        errorCode: 'too-many-items',
        error: `El pedido supera el límite máximo permitido de ${MAX_ORDER_ITEMS} líneas.`,
      })
    );
    return;
  }

  // Pre-validate item shapes & unit limits BEFORE touching catalog or Firestore
  let requestedTotalUnits = 0;
  for (const rawItem of body.items) {
    if (!rawItem || typeof rawItem !== 'object') {
      res.status(400).send(
        JSON.stringify({
          ok: false,
          orderId,
          persisted: false,
          errorKind: 'permanent',
          errorCode: 'invalid-item',
          error: 'Artículo inválido en el pedido.',
        })
      );
      return;
    }
    const rawPid = String(rawItem.productId || '').trim();
    const rawQty = Math.floor(Number(rawItem.quantity));
    if (
      !/^[a-zA-Z0-9_-]{1,128}$/.test(rawPid) ||
      !Number.isInteger(rawQty) ||
      rawQty < 1 ||
      rawQty > MAX_QTY_PER_ITEM
    ) {
      res.status(400).send(
        JSON.stringify({
          ok: false,
          orderId,
          persisted: false,
          errorKind: 'permanent',
          errorCode: 'invalid-quantity',
          error: 'Producto o cantidad inválida en el pedido.',
        })
      );
      return;
    }
    requestedTotalUnits += rawQty;
    if (requestedTotalUnits > MAX_TOTAL_UNITS_PER_ORDER) {
      res.status(400).send(
        JSON.stringify({
          ok: false,
          orderId,
          persisted: false,
          errorKind: 'permanent',
          errorCode: 'too-many-units',
          error: `El pedido supera el límite máximo de ${MAX_TOTAL_UNITS_PER_ORDER} unidades.`,
        })
      );
      return;
    }
  }

  // Duplicate payload fingerprint guard (prevents accidental rapid double-submit with a new orderId within 20s)
  const fpSource = JSON.stringify({
    phone: phone.replace(/[^0-9]/g, ''),
    items: body.items.map((it) => [it?.productId, it?.quantity, it?.selectedShade?.id || '']),
  });
  const fingerprint = crypto.createHash('sha256').update(fpSource).digest('hex');
  const existingFp = recentFingerprints.get(fingerprint);
  if (
    existingFp &&
    existingFp.orderId !== orderId &&
    Date.now() - existingFp.createdAt < 20 * 1000
  ) {
    res.status(200).send(
      JSON.stringify({
        ok: true,
        orderId: existingFp.orderId,
        persisted: true,
        deduplicated: true,
        remoteBackupSent: false,
      })
    );
    return;
  }

  // Cold-start optimized catalog load:
  // Reuses validated persistent backup + 1 lightweight settings/store sentinel read on cold containers
  // so cold /api/orders invocations do NOT scan the entire products/brands/categories collections!
  const catalog = await loadServerCatalog({ preferSharedBackupOnColdStart: true });
  if (!catalog || catalog.products.length === 0) {
    res.status(503).send(
      JSON.stringify({
        ok: false,
        orderId,
        persisted: false,
        deduplicated: false,
        remoteBackupSent: false,
        errorKind: 'transient',
        errorCode: 'catalog-unavailable',
        verificationStatus: 'unverified_client_fallback',
        error: 'Catálogo servidor temporalmente no disponible para validación automática.',
      })
    );
    return;
  }

  const productsById = new Map<string, Record<string, unknown>>();
  for (const prod of catalog.products) {
    if (typeof prod.id === 'string' && prod.id) {
      productsById.set(prod.id, prod);
    }
  }

  // Validate EVERY SINGLE ITEM server-side against authoritative catalog
  const validatedItems: ValidatedOrderItem[] = [];
  let calculatedSubtotal = 0;

  for (const rawItem of body.items) {
    if (!rawItem || typeof rawItem !== 'object') {
      res.status(400).send(
        JSON.stringify({
          ok: false,
          orderId,
          persisted: false,
          errorKind: 'permanent',
          errorCode: 'invalid-item',
          error: 'Artículo inválido en el pedido.',
        })
      );
      return;
    }
    const productId = String(rawItem.productId || '').trim();
    const qty = Math.floor(Number(rawItem.quantity));
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(productId) || !Number.isInteger(qty) || qty < 1 || qty > MAX_QTY_PER_ITEM) {
      res.status(400).send(
        JSON.stringify({
          ok: false,
          orderId,
          persisted: false,
          errorKind: 'permanent',
          errorCode: 'invalid-quantity',
          error: 'Producto o cantidad inválida en el pedido.',
        })
      );
      return;
    }

    const canonical = productsById.get(productId);
    if (!canonical || !isProductAvailableServer(canonical)) {
      res.status(409).send(
        JSON.stringify({
          ok: false,
          orderId,
          persisted: false,
          errorKind: 'permanent',
          errorCode: 'item-unavailable',
          error: `El producto "${String(canonical?.name || productId)}" no está disponible actualmente.`,
        })
      );
      return;
    }

    const unitPrice = Math.round(Number(canonical.price));
    if (!Number.isFinite(unitPrice) || unitPrice <= 0 || unitPrice > 100000000) {
      res.status(409).send(
        JSON.stringify({
          ok: false,
          orderId,
          persisted: false,
          errorKind: 'permanent',
          errorCode: 'invalid-price',
          error: `El precio del producto "${String(canonical.name)}" no es válido.`,
        })
      );
      return;
    }

    const availability = String(canonical.catalogAvailability || '').trim();
    const shades = Array.isArray(canonical.shades)
      ? (canonical.shades as Array<Record<string, unknown>>)
      : [];

    let resolvedShade: ValidatedOrderItem['selectedShade'];
    let resolvedImage = sanitizeImageUrl(canonical.imageUrl);

    if (shades.length > 0) {
      const requestedShadeId = String(rawItem.selectedShade?.id || '').trim();
      const matchedShade = requestedShadeId
        ? shades.find((s) => String(s?.id || '') === requestedShadeId)
        : shades.find((s) => isShadeAvailableServer(canonical, s)) || shades[0];

      if (!matchedShade || !isShadeAvailableServer(canonical, matchedShade)) {
        res.status(409).send(
          JSON.stringify({
            ok: false,
            orderId,
            persisted: false,
            errorKind: 'permanent',
            errorCode: 'shade-unavailable',
            error: `La variante seleccionada de "${String(canonical.name)}" ya no está disponible.`,
          })
        );
        return;
      }

      if (availability !== 'available') {
        const realShadeStock = Math.max(0, Math.floor(Number(matchedShade.stock || 0)));
        if (qty > realShadeStock) {
          res.status(409).send(
            JSON.stringify({
              ok: false,
              orderId,
              persisted: false,
              errorKind: 'permanent',
              errorCode: 'insufficient-stock',
              error: `Stock insuficiente para "${String(canonical.name)} (${String(matchedShade.name)})". Disponible: ${realShadeStock}.`,
            })
          );
          return;
        }
      }

      resolvedShade = {
        id: String(matchedShade.id || '').trim().slice(0, 128),
        name: String(matchedShade.name || '').trim().slice(0, 120),
        colorHex: String(matchedShade.colorHex || '#E8BFCB').trim().slice(0, 32),
        ...(typeof matchedShade.finish === 'string' && matchedShade.finish.trim()
          ? { finish: matchedShade.finish.trim().slice(0, 40) }
          : {}),
      };
      const shadeImg = sanitizeImageUrl(matchedShade.imageUrl);
      if (shadeImg) resolvedImage = shadeImg;
    } else if (availability !== 'available') {
      const realStock = Math.max(0, Math.floor(Number(canonical.stock || 0)));
      if (qty > realStock) {
        res.status(409).send(
          JSON.stringify({
            ok: false,
            orderId,
            persisted: false,
            errorKind: 'permanent',
            errorCode: 'insufficient-stock',
            error: `Stock insuficiente para "${String(canonical.name)}". Disponible: ${realStock}.`,
          })
        );
        return;
      }
    }

    const rawVariantType = String(canonical.variantType || 'tono');
    const variantType: 'tono' | 'aroma' | 'estilo' =
      rawVariantType === 'aroma' || rawVariantType === 'estilo' ? rawVariantType : 'tono';
    const fulfillmentType: 'stock' | 'catalog' =
      availability === 'available' ? 'catalog' : 'stock';

    calculatedSubtotal += unitPrice * qty;
    validatedItems.push({
      productId,
      name: String(canonical.name || '').trim().slice(0, 200),
      price: unitPrice,
      quantity: qty,
      imageUrl: validatedItems.length >= 60 ? '' : resolvedImage,
      variantType,
      ...(resolvedShade ? { selectedShade: resolvedShade } : {}),
      fulfillmentType,
    });
  }

  if (!Number.isFinite(calculatedSubtotal) || calculatedSubtotal <= 0 || calculatedSubtotal > 1000000000) {
    res.status(400).send(
      JSON.stringify({
        ok: false,
        orderId,
        persisted: false,
        errorKind: 'permanent',
        errorCode: 'invalid-subtotal',
        error: 'Subtotal fuera de rango técnico.',
      })
    );
    return;
  }

  const rawCouponCode =
    typeof body.couponCode === 'string' && body.couponCode.trim().length > 0
      ? normalizeCouponCode(body.couponCode)
      : '';

  let validatedCoupon: ServerValidatedCouponResult | null = null;
  if (rawCouponCode) {
    const couponCheck = await fetchAndValidateCouponServer(rawCouponCode, calculatedSubtotal);
    if (isCouponValidationFailure(couponCheck)) {
      res.status(couponCheck.status).send(
        JSON.stringify({
          ok: false,
          orderId,
          persisted: false,
          errorKind: couponCheck.status >= 500 ? 'transient' : 'permanent',
          errorCode: couponCheck.errorCode,
          error: couponCheck.error,
        })
      );
      return;
    }
    validatedCoupon = couponCheck;
  }

  const pricing = computeOrderPricing({
    subtotal: calculatedSubtotal,
    city,
    settings: catalog.settings,
    coupon: validatedCoupon?.coupon || null,
  });
  const discount = pricing.discount;
  const shippingCost = pricing.shippingCost;
  const total = pricing.total;

  if (total < 0 || total > 1000000000) {
    res.status(400).send(
      JSON.stringify({
        ok: false,
        orderId,
        persisted: false,
        errorKind: 'permanent',
        errorCode: 'invalid-total',
        error: 'Total fuera de rango técnico.',
      })
    );
    return;
  }

  const attribution = sanitizeOrderAttribution(body.attribution);

  // Detect any price/total mismatch between what the shopper's cached catalog showed vs server catalog
  const quotedTotalRaw = Number(body.clientQuotedTotal);
  const quotedSubtotalRaw = Number(body.clientQuotedSubtotal);
  const hasClientQuote = Number.isFinite(quotedTotalRaw) && quotedTotalRaw > 0;
  const clientQuotedTotal = hasClientQuote ? Math.round(quotedTotalRaw) : undefined;
  const subtotalDiffers =
    Number.isFinite(quotedSubtotalRaw) &&
    quotedSubtotalRaw > 0 &&
    Math.round(quotedSubtotalRaw) !== calculatedSubtotal;
  const totalDiffers =
    typeof clientQuotedTotal === 'number' && clientQuotedTotal !== total;
  const priceMismatch = Boolean(totalDiffers || subtotalDiffers);

  const nowIso = new Date().toISOString();
  const createdAt =
    typeof body.createdAt === 'string' && !Number.isNaN(Date.parse(body.createdAt))
      ? new Date(body.createdAt).toISOString()
      : nowIso;

  const integritySecretConfigured = isOrderIntegritySecretConfigured();
  const isBackupCatalog =
    catalog.stale || catalog.source === 'static-backup' || catalog.source === 'external-backup';

  // Never classify an order as server_verified / backup_verified unless a server-only HMAC
  // secret is configured so admins can cryptographically verify the persisted record later.
  const verificationStatus: OrderVerificationStatus = !integritySecretConfigured
    ? 'pending_manual_review'
    : isBackupCatalog
    ? 'backup_verified'
    : 'server_verified';

  const baseNote =
    verificationStatus === 'pending_manual_review'
      ? '[verificacion:pending_manual_review] Pedido registrado sin firma criptográfica de servidor configurada. Revisar manualmente totales y disponibilidad antes de despachar.'
      : verificationStatus === 'backup_verified'
      ? '[verificacion:backup_verified] Pedido validado y firmado con respaldo vigente de catálogo. Pendiente de confirmación por WhatsApp.'
      : '[verificacion:server_verified] Pedido validado y firmado por servidor Dulzara. Pendiente de confirmación por WhatsApp.';

  const couponNote = validatedCoupon
    ? ` [cupón:${validatedCoupon.coupon.code}${discount > 0 ? ` -${formatCopCompact(discount)}` : ' envío gratis'}]`
    : '';

  const mismatchNote = priceMismatch
    ? ` ⚠️ Diferencia de precio detectada: clienta vio ${formatCopCompact(
        clientQuotedTotal ?? quotedSubtotalRaw
      )}, catálogo vigente calcula ${formatCopCompact(total)}. Confirmar total con la clienta antes de despachar.`
    : '';

  const statusNotes = `${baseNote}${couponNote}${mismatchNote}`.slice(0, 1000);

  let orderDoc: ValidatedOrderDocument = {
    id: orderId,
    customer: {
      fullName,
      phone,
      department,
      city,
      address,
      neighborhood,
      ...(notes ? { notes } : {}),
    },
    items: validatedItems,
    subtotal: calculatedSubtotal,
    ...(validatedCoupon ? { couponCode: validatedCoupon.coupon.code, discount } : {}),
    shippingCost,
    total,
    status: 'pendiente',
    stockDeducted: false,
    statusNotes,
    whatsappSent: false,
    createdAt,
    updatedAt: nowIso,
    verificationStatus,
    ...(priceMismatch ? { priceMismatch: true } : {}),
    ...(typeof clientQuotedTotal === 'number' ? { clientQuotedTotal } : {}),
    ...(attribution ? { attribution } : {}),
  };

  const integrityTag = computeOptionalIntegrityTag(orderDoc);
  if (integrityTag) {
    orderDoc.integrityTag = integrityTag;
  }

  // Compact item imageUrls if serialized document approaches Firestore 1 MiB limit
  if (Buffer.byteLength(JSON.stringify(orderDoc), 'utf8') > FIRESTORE_SAFE_DOC_BYTES) {
    orderDoc = {
      ...orderDoc,
      items: orderDoc.items.map((it) => ({ ...it, imageUrl: '' })),
    };
    if (Buffer.byteLength(JSON.stringify(orderDoc), 'utf8') > FIRESTORE_SAFE_DOC_BYTES) {
      res.status(413).send(
        JSON.stringify({
          ok: false,
          orderId,
          persisted: false,
          errorKind: 'permanent',
          errorCode: 'document-too-large',
          error: 'El pedido supera el tamaño máximo técnico de documento (1 MiB).',
        })
      );
      return;
    }
  }

  // Persist to Firestore (idempotent create + atomic coupon usedCount increment with 1 retry on precondition failure)
  let couponCommit: CouponCommitSpec | undefined = validatedCoupon
    ? { docName: validatedCoupon.docName, updateTime: validatedCoupon.updateTime }
    : undefined;
  let firestoreRes = await persistOrderToFirestoreRest(orderDoc, couponCommit);

  if (!firestoreRes.ok && firestoreRes.preconditionFailed && validatedCoupon) {
    const retryCoupon = await fetchAndValidateCouponServer(
      validatedCoupon.coupon.code,
      calculatedSubtotal
    );
    if (isCouponValidationFailure(retryCoupon)) {
      res.status(retryCoupon.status).send(
        JSON.stringify({
          ok: false,
          orderId,
          persisted: false,
          errorKind: retryCoupon.status >= 500 ? 'transient' : 'permanent',
          errorCode: retryCoupon.errorCode,
          error: retryCoupon.error,
        })
      );
      return;
    }
    couponCommit = { docName: retryCoupon.docName, updateTime: retryCoupon.updateTime };
    firestoreRes = await persistOrderToFirestoreRest(orderDoc, couponCommit);
  }

  // ALWAYS attempt configured Firestore-independent remote backup webhook (even on Firestore quota 429!)
  const remoteBackup = await forwardToConfiguredRemoteBackup(orderDoc, {
    firestorePersisted: firestoreRes.ok,
    verificationStatus,
  });

  if (firestoreRes.ok) {
    recentOrderIds.set(orderId, { createdAt: Date.now(), persisted: true });
    recentFingerprints.set(fingerprint, { orderId, createdAt: Date.now() });
    res.status(200).send(
      JSON.stringify({
        ok: true,
        orderId,
        persisted: true,
        deduplicated: Boolean(firestoreRes.deduplicated),
        remoteBackupSent: remoteBackup.sent,
        writeMode: firestoreRes.writeMode || 'public_rest',
        verificationStatus,
        priceMismatch,
        ...(typeof clientQuotedTotal === 'number' ? { clientQuotedTotal } : {}),
        serverTotal: total,
        serverSubtotal: calculatedSubtotal,
        serverShippingCost: shippingCost,
        ...(validatedCoupon ? { couponCode: validatedCoupon.coupon.code, serverDiscount: discount } : {}),
        order: orderDoc,
      })
    );
    return;
  }

  // If Firestore failed (e.g. quota exhausted) but independent remote backup succeeded,
  // report HTTP 202 with explicit firestoreErrorKind so the client can apply quota cooldown cleanly
  // while knowing the independent remote copy succeeded.
  if (remoteBackup.sent) {
    recentOrderIds.set(orderId, { createdAt: Date.now(), persisted: false });
    res.status(202).send(
      JSON.stringify({
        ok: true,
        orderId,
        persisted: false,
        deduplicated: false,
        remoteBackupSent: true,
        writeMode: firestoreRes.writeMode || 'public_rest',
        errorKind: firestoreRes.errorKind || 'transient',
        firestoreErrorKind: firestoreRes.errorKind || 'transient',
        errorCode: firestoreRes.errorCode || 'firestore-fallback',
        verificationStatus,
        priceMismatch,
        ...(typeof clientQuotedTotal === 'number' ? { clientQuotedTotal } : {}),
        serverTotal: total,
        serverSubtotal: calculatedSubtotal,
        serverShippingCost: shippingCost,
        ...(validatedCoupon ? { couponCode: validatedCoupon.coupon.code, serverDiscount: discount } : {}),
        order: orderDoc,
      })
    );
    return;
  }

  const normalizedErrorKind: OrderApiErrorKind = firestoreRes.errorKind || 'transient';
  const httpCode =
    normalizedErrorKind === 'quota'
      ? 503
      : firestoreRes.status && firestoreRes.status >= 400
      ? firestoreRes.status
      : 503;

  res.status(httpCode).send(
    JSON.stringify({
      ok: false,
      orderId,
      persisted: false,
      deduplicated: false,
      remoteBackupSent: false,
      remoteBackupConfigured: remoteBackup.configured,
      writeMode: firestoreRes.writeMode || 'public_rest',
      errorKind: normalizedErrorKind,
      firestoreErrorKind: normalizedErrorKind,
      errorCode: firestoreRes.errorCode || (normalizedErrorKind === 'quota' ? 'resource-exhausted' : 'service-unavailable'),
      verificationStatus,
      priceMismatch,
      ...(typeof clientQuotedTotal === 'number' ? { clientQuotedTotal } : {}),
      serverTotal: total,
      serverSubtotal: calculatedSubtotal,
      order: orderDoc,
      error:
        normalizedErrorKind === 'quota'
          ? 'Cuota temporal de base de datos agotada. El pedido continúa por WhatsApp y se reintentará automáticamente.'
          : 'No se pudo registrar el pedido en este momento.',
    })
  );
}
