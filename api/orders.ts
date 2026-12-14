import crypto from 'node:crypto';
import {
  FIRESTORE_BASE,
  FirestoreValue,
  loadServerCatalog,
  resolveAllowedCorsOrigin,
} from './_lib/catalogCore';

interface ApiRequestLike {
  method?: string;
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

interface IncomingOrderBody {
  orderId?: string;
  honeypot?: string;
  _hp?: string;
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
  shippingCost: number;
  total: number;
  status: 'pendiente';
  stockDeducted: false;
  statusNotes: string;
  whatsappSent: false;
  createdAt: string;
  updatedAt: string;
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

function computeShippingCostServer(
  settings: Record<string, unknown> | null,
  city: string,
  subtotal: number
): number {
  const freeThresholdRaw = Number(settings?.freeShippingThreshold);
  const freeThreshold =
    Number.isFinite(freeThresholdRaw) && freeThresholdRaw >= 0 ? Math.round(freeThresholdRaw) : 80000;
  if (subtotal >= freeThreshold) return 0;

  const normCity = city.trim().toLowerCase();
  const baseStandard = Number(settings?.standardShippingCost);
  const fallbackRate =
    Number.isFinite(baseStandard) && baseStandard >= 0 ? Math.round(baseStandard) : 10000;

  if (normCity === 'soledad') {
    const sol = Number(settings?.soledadShippingCost);
    return Number.isFinite(sol) && sol >= 0 ? Math.round(sol) : fallbackRate;
  }
  const bq = Number(settings?.barranquillaShippingCost);
  return Number.isFinite(bq) && bq >= 0 ? Math.round(bq) : fallbackRate;
}

async function persistOrderToFirestoreRest(
  order: ValidatedOrderDocument
): Promise<{ ok: boolean; deduplicated?: boolean; status: number; errorKind?: 'quota' | 'permission' | 'transient' }> {
  const fields: Record<string, FirestoreValue> = {};
  for (const [k, v] of Object.entries(order)) {
    if (v !== undefined) {
      fields[k] = encodeFirestoreValue(v);
    }
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    // POST /orders?documentId={orderId} is an atomic idempotent create:
    // returns 200 on first create, 409 ALREADY_EXISTS if orderId was already created (zero duplicates).
    const res = await fetch(
      `${FIRESTORE_BASE}/orders?documentId=${encodeURIComponent(order.id)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fields }),
        signal: controller.signal,
      }
    );
    clearTimeout(timer);

    if (res.ok) {
      return { ok: true, status: 200 };
    }
    if (res.status === 409) {
      return { ok: true, deduplicated: true, status: 409 };
    }
    if (res.status === 429) {
      return { ok: false, status: 429, errorKind: 'quota' };
    }
    if (res.status === 400 || res.status === 403) {
      return { ok: false, status: res.status, errorKind: 'permission' };
    }
    return { ok: false, status: res.status, errorKind: 'transient' };
  } catch {
    clearTimeout(timer);
    return { ok: false, status: 0, errorKind: 'transient' };
  }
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
  meta: { firestorePersisted: boolean; verificationStatus: string }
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
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'OPTIONS') {
    res.status(204).send('');
    return;
  }

  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  if (req.method !== 'POST') {
    res.status(405).send(JSON.stringify({ ok: false, error: 'Method not allowed' }));
    return;
  }

  let body: IncomingOrderBody;
  try {
    if (typeof req.body === 'string') {
      if (Buffer.byteLength(req.body, 'utf8') > MAX_BODY_BYTES) {
        res.status(413).send(JSON.stringify({ ok: false, error: 'Payload too large' }));
        return;
      }
      body = JSON.parse(req.body) as IncomingOrderBody;
    } else if (req.body && typeof req.body === 'object') {
      const serializedSize = Buffer.byteLength(JSON.stringify(req.body), 'utf8');
      if (serializedSize > MAX_BODY_BYTES) {
        res.status(413).send(JSON.stringify({ ok: false, error: 'Payload too large' }));
        return;
      }
      body = req.body as IncomingOrderBody;
    } else {
      res.status(400).send(JSON.stringify({ ok: false, error: 'Invalid request body' }));
      return;
    }
  } catch {
    res.status(400).send(JSON.stringify({ ok: false, error: 'Malformed JSON body' }));
    return;
  }

  // Spam honeypot check
  if (
    (typeof body.honeypot === 'string' && body.honeypot.trim().length > 0) ||
    (typeof body._hp === 'string' && body._hp.trim().length > 0)
  ) {
    res.status(400).send(JSON.stringify({ ok: false, error: 'Invalid submission' }));
    return;
  }

  // Order ID format check
  const orderId = String(body.orderId || '').trim();
  if (!/^[a-zA-Z0-9_-]{6,128}$/.test(orderId)) {
    res.status(400).send(JSON.stringify({ ok: false, error: 'Invalid orderId format' }));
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
        errorKind: 'rate_limited',
        error: 'Demasiadas solicitudes de pedido. Intenta nuevamente en unos momentos.',
      })
    );
    return;
  }

  // Validate customer details
  const rawCustomer = body.customer;
  if (!rawCustomer || typeof rawCustomer !== 'object') {
    res.status(400).send(JSON.stringify({ ok: false, error: 'Missing customer information' }));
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
      JSON.stringify({ ok: false, error: 'Datos de entrega incompletos o inválidos.' })
    );
    return;
  }

  if (!Array.isArray(body.items) || body.items.length === 0) {
    res.status(400).send(JSON.stringify({ ok: false, error: 'El carrito está vacío.' }));
    return;
  }

  if (body.items.length > 500) {
    res.status(400).send(
      JSON.stringify({
        ok: false,
        error: 'El pedido supera el límite técnico máximo de 500 líneas por documento.',
      })
    );
    return;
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
      })
    );
    return;
  }

  // Load authoritative shared cached catalog (0 per-item Firestore reads!)
  const catalog = await loadServerCatalog();
  if (!catalog || catalog.products.length === 0) {
    res.status(503).send(
      JSON.stringify({
        ok: false,
        errorKind: 'catalog_unavailable',
        verificationStatus: 'pending_manual_verification',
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
      res.status(400).send(JSON.stringify({ ok: false, error: 'Artículo inválido en el pedido.' }));
      return;
    }
    const productId = String(rawItem.productId || '').trim();
    const qty = Math.floor(Number(rawItem.quantity));
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(productId) || !Number.isInteger(qty) || qty < 1 || qty > 10000) {
      res.status(400).send(
        JSON.stringify({ ok: false, error: 'Producto o cantidad inválida en el pedido.' })
      );
      return;
    }

    const canonical = productsById.get(productId);
    if (!canonical || !isProductAvailableServer(canonical)) {
      res.status(409).send(
        JSON.stringify({
          ok: false,
          errorKind: 'item_unavailable',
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
          errorKind: 'invalid_price',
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
            errorKind: 'shade_unavailable',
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
              errorKind: 'insufficient_stock',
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
            errorKind: 'insufficient_stock',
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
    res.status(400).send(JSON.stringify({ ok: false, error: 'Subtotal fuera de rango técnico.' }));
    return;
  }

  const shippingCost = computeShippingCostServer(catalog.settings, city, calculatedSubtotal);
  const total = calculatedSubtotal + shippingCost;
  if (total > 1000000000) {
    res.status(400).send(JSON.stringify({ ok: false, error: 'Total fuera de rango técnico.' }));
    return;
  }

  const nowIso = new Date().toISOString();
  const createdAt =
    typeof body.createdAt === 'string' && !Number.isNaN(Date.parse(body.createdAt))
      ? new Date(body.createdAt).toISOString()
      : nowIso;

  const verificationStatus = catalog.stale
    ? 'validated_from_cached_backup'
    : 'validated_server_catalog';

  const statusNotes = catalog.stale
    ? 'Pedido recibido en modo respaldo de catálogo. Pendiente de validación manual y confirmación por WhatsApp.'
    : 'Pedido validado por servidor Dulzara. Pendiente de confirmación por WhatsApp.';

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
    shippingCost,
    total,
    status: 'pendiente',
    stockDeducted: false,
    statusNotes,
    whatsappSent: false,
    createdAt,
    updatedAt: nowIso,
  };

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
          errorKind: 'document_too_large',
          error: 'El pedido supera el tamaño máximo técnico de documento (1 MiB).',
        })
      );
      return;
    }
  }

  // Persist to Firestore (idempotent create)
  const firestoreRes = await persistOrderToFirestoreRest(orderDoc);

  // Optional Firestore-independent remote backup webhook (ONLY if explicitly configured via server env vars)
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
        verificationStatus,
        remoteBackupSent: remoteBackup.sent,
        order: orderDoc,
      })
    );
    return;
  }

  // If Firestore failed (e.g. quota exhausted) but independent remote backup succeeded, report clearly
  if (remoteBackup.sent) {
    recentOrderIds.set(orderId, { createdAt: Date.now(), persisted: false });
    res.status(202).send(
      JSON.stringify({
        ok: true,
        orderId,
        persisted: false,
        remoteBackupSent: true,
        firestoreErrorKind: firestoreRes.errorKind || 'transient',
        verificationStatus,
        order: orderDoc,
      })
    );
    return;
  }

  const httpCode = firestoreRes.errorKind === 'quota' ? 503 : firestoreRes.status || 503;
  res.status(httpCode).send(
    JSON.stringify({
      ok: false,
      orderId,
      persisted: false,
      remoteBackupConfigured: remoteBackup.configured,
      errorKind: firestoreRes.errorKind || 'transient',
      verificationStatus,
      order: orderDoc,
    })
  );
}
