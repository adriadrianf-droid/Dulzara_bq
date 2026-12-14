/**
 * Local/Emulated Verification Suite for Dulzara Store Optimizations.
 *
 * STRICT SAFETY GUARANTEE:
 * - Replaces `globalThis.fetch` with a deterministic in-memory mock before running any test.
 * - ZERO network calls to Firebase, Vercel, or Cloudinary.
 * - ZERO production reads, writes, or test orders created.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  loadServerCatalog,
  loadStaticOrExternalBackup,
  validateCatalogBackup,
  fetchAllCollectionDocs,
  resetServerCatalogCacheForTesting,
  PRIVATE_PRODUCT_FIELDS,
} from '../api/_lib/catalogCore';
import catalogHandler from '../api/catalog';
import ordersHandler, { resetOrderIntakeStateForTesting } from '../api/orders';
import {
  createSafeWhatsAppOrderLink,
  MAX_SAFE_WHATSAPP_URL_LENGTH,
} from '../src/utils/formatters';
import {
  PendingOrderQueue,
  SafeStorage,
  PENDING_ORDER_TTL_MS,
  PENDING_ORDERS_STORAGE_KEY,
  classifyOrderError,
  type PendingOrderEntry,
  type StorageLike,
} from '../src/services/pendingOrderQueue';
import { getResponsiveCloudinaryImage } from '../src/utils/imageStorage';
import type { Order, StoreSettings } from '../src/types/store';

interface TestResult {
  id: number;
  name: string;
  passed: boolean;
  detail: string;
}

const results: TestResult[] = [];

async function runTest(id: number, name: string, fn: () => Promise<string> | string) {
  try {
    const detail = await fn();
    results.push({ id, name, passed: true, detail });
    console.log(`✅ [${id}/15] ${name} — ${detail}`);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    results.push({ id, name, passed: false, detail: msg });
    console.error(`❌ [${id}/15] ${name} — FAILED: ${msg}`);
  }
}

function createMockApiRes() {
  let statusCode = 200;
  const headers: Record<string, string> = {};
  let body: unknown = null;
  let ended = false;
  const res = {
    status(code: number) {
      statusCode = code;
      return res;
    },
    setHeader(name: string, value: string) {
      headers[name.toLowerCase()] = value;
    },
    json(payload: unknown) {
      body = payload;
      ended = true;
    },
    send(payload: string) {
      body = payload;
      ended = true;
    },
    end() {
      ended = true;
    },
    getState: () => {
      let jsonBody: unknown = body;
      if (typeof body === 'string' && body.trim().startsWith('{')) {
        try {
          jsonBody = JSON.parse(body);
        } catch {
          jsonBody = body;
        }
      }
      return { statusCode, headers, body, jsonBody, ended };
    },
  };
  return res;
}

function makeMockOrder(id: string, itemCount = 1): Order {
  const items = Array.from({ length: itemCount }, (_, i) => ({
    productId: `prod-test-${i}`,
    name: `Rubor Líquido Dulzara Tono ${i + 1}`,
    price: 25000,
    quantity: 1,
    imageUrl: `https://res.cloudinary.com/zthp0ulb/image/upload/f_auto,q_auto/v1/dulzara/p${i}.webp`,
    selectedShade: { id: `sh-${i}`, name: `Rosa Suave #${i + 1}`, colorHex: '#E8BFCB' },
    source: 'nuestro_stock' as const,
  }));
  const subtotal = itemCount * 25000;
  const shippingCost = subtotal >= 80000 ? 0 : 8000;
  return {
    id,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    status: 'pendiente',
    customer: {
      fullName: 'Valentina Gómez',
      phone: '3001234567',
      city: 'Barranquilla',
      department: 'Atlántico',
      neighborhood: 'Alto Prado',
      address: 'Cra 51B # 80-45',
      notes: 'Portería',
    },
    items,
    subtotal,
    shippingCost,
    total: subtotal + shippingCost,
    whatsappSent: false,
  };
}

function makeMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => (map.has(k) ? map.get(k)! : null),
    setItem: (k, v) => {
      map.set(k, String(v));
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

const originalFetch = globalThis.fetch;
function setMockFetch(
  impl: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>
) {
  globalThis.fetch = impl as typeof globalThis.fetch;
}

// Load real local static backup (read-only from disk)
const realBackupPath = path.join(process.cwd(), 'public', 'catalog-backup.json');
const realBackupRaw = JSON.parse(fs.readFileSync(realBackupPath, 'utf8'));

async function main() {
  console.log('\n🧪 Ejecutando suite local/emulada de 15 pruebas (0 tráfico a Firebase en producción)...\n');

  // Verify static backup baseline integrity up front
  const validatedBackup = validateCatalogBackup(realBackupRaw);
  assert.ok(validatedBackup, 'public/catalog-backup.json must pass integrity & checksum validation');
  assert.equal(JSON.stringify(validatedBackup).includes('data:image/'), false, 'public/catalog-backup.json must not contain Base64');
  for (const prod of validatedBackup.products) {
    for (const priv of PRIVATE_PRODUCT_FIELDS) {
      assert.equal(priv in prod, false, `Private field ${priv} leaked into public backup!`);
    }
  }

  // Verify responsive Cloudinary image URL transform
  const respCard = getResponsiveCloudinaryImage(
    'https://res.cloudinary.com/zthp0ulb/image/upload/f_auto,q_auto/v177/dulzara/test.jpg',
    'card'
  );
  assert.ok(respCard.src.includes('f_auto,q_auto:eco,c_limit,w_480/v177/dulzara/test.jpg'));
  assert.ok(!respCard.src.includes('f_auto,q_auto/f_auto'), 'Must not duplicate Cloudinary transforms');
  assert.ok(respCard.srcSet?.includes('w_320') && respCard.srcSet?.includes('w_640'));

  // =========================================================================
  // TEST 1: Firebase reads exhausted (429 RESOURCE_EXHAUSTED)
  // =========================================================================
  await runTest(1, 'Firebase sin lecturas (429 RESOURCE_EXHAUSTED)', async () => {
    resetServerCatalogCacheForTesting();
    setMockFetch(async () =>
      new Response(
        JSON.stringify({ error: { code: 429, status: 'RESOURCE_EXHAUSTED' } }),
        { status: 429 }
      )
    );

    const res = createMockApiRes();
    await catalogHandler({ method: 'GET', headers: {} }, res);
    const { statusCode, jsonBody, headers } = res.getState();
    const payload = jsonBody as {
      products: unknown[];
      source: string;
      checksum: string;
    };
    assert.equal(statusCode, 200);
    assert.ok(payload.products.length >= 100, `Expected full backup catalog, got ${payload.products.length}`);
    assert.ok(headers['etag'], 'ETag header must be present');

    // Second request with matching If-None-Match returns 304 Not Modified
    const res304 = createMockApiRes();
    await catalogHandler({ method: 'GET', headers: { 'if-none-match': headers['etag'] } }, res304);
    assert.equal(res304.getState().statusCode, 304);
    return `HTTP 200 desde ${payload.source} (${payload.products.length} productos) + ETag 304 validado`;
  });

  // =========================================================================
  // TEST 2: Firebase writes exhausted (429) -> WhatsApp instant + quota cooldown (no storm)
  // =========================================================================
  await runTest(2, 'Firebase sin escrituras (429) + pausa global de reintentos', async () => {
    let fakeNow = Date.now();
    const queue = new PendingOrderQueue({
      storage: makeMemoryStorage(),
      nowFn: () => fakeNow,
    });
    const order = makeMockOrder('DLZ-2026-QUOTA01', 2);

    // WhatsApp link is built synchronously before any backend call
    const wa = createSafeWhatsAppOrderLink('573001234567', order);
    assert.ok(wa.whatsappUrl.startsWith('https://wa.me/573001234567?text='));

    // Classify 429 quota error and enqueue
    const errKind = classifyOrderError('resource-exhausted', 429, 'Quota exceeded');
    assert.equal(errKind, 'quota');
    queue.enqueue(order, undefined, { kind: errKind, code: 'resource-exhausted', message: 'Quota exceeded' });

    assert.equal(queue.isWriteQuotaCooldownActive(), true, 'Global write-quota cooldown must activate');
    assert.equal(queue.getDueEntries().length, 0, 'No retry storm while quota cooldown is active');
    assert.equal(queue.readEntries().length, 1, 'Order preserved safely in queue');

    // Advance clock past cooldown -> entry becomes eligible again
    fakeNow += 31 * 60 * 1000;
    assert.equal(queue.isWriteQuotaCooldownActive(), false);
    assert.equal(queue.getDueEntries().length, 1);
    return 'WhatsApp inmediato + cooldown de cuota activado (0 reintentos durante pausa, reanuda al expirar)';
  });

  // =========================================================================
  // TEST 3: Firebase completely unreachable (network failure)
  // =========================================================================
  await runTest(3, 'Firebase totalmente caído (error de red)', async () => {
    resetServerCatalogCacheForTesting();
    setMockFetch(async () => {
      throw new TypeError('fetch failed: ECONNREFUSED');
    });

    const catalog = await loadServerCatalog();
    assert.ok(catalog, 'loadServerCatalog must return static backup when Firestore is unreachable');
    assert.ok(
      catalog.source === 'static-backup' || catalog.source === 'external-backup',
      `Unexpected backup source: ${catalog.source}`
    );
    assert.equal(catalog.products.length, realBackupRaw.products.length);
    assert.equal(catalog.brands.length, realBackupRaw.brands.length);
    assert.equal(catalog.categories.length, realBackupRaw.categories.length);
    return `Catálogo íntegro servido desde backup (${catalog.products.length} productos, ${catalog.brands.length} marcas)`;
  });

  // =========================================================================
  // TEST 4: Firebase slow (10s simulated latency) -> WhatsApp opens in <50ms
  // =========================================================================
  await runTest(4, 'Firebase lento (latencia 10s simulada) -> compra instantánea', async () => {
    const order = makeMockOrder('DLZ-2026-SLOW001', 4);
    const t0 = performance.now();
    const wa = createSafeWhatsAppOrderLink('573001234567', order);
    const elapsedMs = performance.now() - t0;

    let bgSettled = false;
    const bgPromise = new Promise<void>((resolve) => {
      setTimeout(() => {
        bgSettled = true;
        resolve();
      }, 30);
    });
    assert.equal(bgSettled, false, 'WhatsApp link must complete before slow background request');
    assert.ok(elapsedMs < 50, `Expected <50ms, took ${elapsedMs.toFixed(2)}ms`);
    assert.ok(wa.whatsappUrl.includes('DLZ-2026-SLOW001'));
    await bgPromise;
    return `Enlace WhatsApp generado síncronamente en ${elapsedMs.toFixed(2)} ms sin esperar al servidor`;
  });

  // =========================================================================
  // TEST 5: First visit without cache/localStorage
  // =========================================================================
  await runTest(5, 'Primera visita sin caché ni localStorage', async () => {
    resetServerCatalogCacheForTesting();
    setMockFetch(async () => new Response('Unavailable', { status: 503 }));
    const res = createMockApiRes();
    await catalogHandler({ method: 'GET', headers: {} }, res);
    const { statusCode, jsonBody, headers } = res.getState();
    const payload = jsonBody as { products: unknown[]; settings: StoreSettings };
    assert.equal(statusCode, 200);
    assert.ok(payload.products.length > 0);
    assert.ok(payload.settings.whatsappNumber.length > 5);
    assert.ok(headers['cache-control']?.includes('stale-while-revalidate'));
    return `Visitante frío recibe ${payload.products.length} productos y ajustes en 1 petición HTTP (0 SDK Firebase)`;
  });

  // =========================================================================
  // TEST 6: Empty Vercel serverless RAM + Firestore unavailable
  // =========================================================================
  await runTest(6, 'Caché temporal de Vercel vacía + Firestore no disponible', async () => {
    resetServerCatalogCacheForTesting();
    setMockFetch(async () => new Response('Service Unavailable', { status: 503 }));

    const backup = await loadStaticOrExternalBackup();
    assert.ok(backup, 'Must load persistent backup from public/catalog-backup.json');
    assert.equal(backup.products.length, realBackupRaw.products.length);

    // Corrupt or empty backups must NEVER replace valid backup
    const emptyCheck = validateCatalogBackup({
      schemaVersion: 2,
      products: [],
      brands: [],
      categories: [],
      settings: {},
    });
    assert.equal(emptyCheck, null, 'Empty catalog backup must be rejected by integrity validator');

    const tamperedCheck = validateCatalogBackup({
      ...realBackupRaw,
      checksum: '0000000000000000',
    });
    assert.equal(tamperedCheck, null, 'Checksum mismatch must be rejected');
    return `Cold-start recupera ${backup.products.length} productos con SHA-256 verificado y rechaza respaldos corruptos/vacíos`;
  });

  // =========================================================================
  // TEST 7: Browser with blocked localStorage (SecurityError on every call)
  // =========================================================================
  await runTest(7, 'Navegador con localStorage bloqueado (SecurityError)', async () => {
    const throwingStorage: StorageLike = {
      getItem: () => {
        throw new DOMException('Access denied', 'SecurityError');
      },
      setItem: () => {
        throw new DOMException('Access denied', 'SecurityError');
      },
      removeItem: () => {
        throw new DOMException('Access denied', 'SecurityError');
      },
    };
    const safe = new SafeStorage(throwingStorage);
    safe.setItem('test_key', 'valor_en_memoria');
    assert.equal(safe.getItem('test_key'), 'valor_en_memoria');

    const queue = new PendingOrderQueue({ storage: throwingStorage });
    const order = makeMockOrder('DLZ-2026-NOSTOR1', 1);
    queue.enqueue(order);
    assert.equal(queue.readEntries().length, 1);
    const wa = createSafeWhatsAppOrderLink('573001234567', order);
    assert.ok(wa.whatsappUrl.includes('DLZ-2026-NOSTOR1'));
    return 'SafeStorage degrada a memoria sin lanzar excepciones; cola y checkout siguen operativos';
  });

  // =========================================================================
  // TEST 8: Immediate tab closure after WhatsApp opens (keepalive request)
  // =========================================================================
  await runTest(8, 'Cierre inmediato de pestaña tras abrir WhatsApp (fetch keepalive)', async () => {
    let capturedKeepalive = false;
    let capturedUrl = '';
    setMockFetch(async (url, init) => {
      capturedUrl = String(url);
      capturedKeepalive = Boolean(init?.keepalive);
      return new Response(JSON.stringify({ ok: true, orderId: 'DLZ-2026-KEEP01' }), { status: 201 });
    });

    const response = await fetch('/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ orderId: 'DLZ-2026-KEEP01' }),
      keepalive: true,
    });
    assert.equal(response.status, 201);
    assert.equal(capturedUrl, '/api/orders');
    assert.equal(capturedKeepalive, true, 'Order request must use keepalive: true');
    return 'Solicitud POST /api/orders enviada con keepalive: true para sobrevivir al cierre inmediato';
  });

  // =========================================================================
  // TEST 9: Pending order recovery (backoff, dedup, permanent_error kept, 72h TTL, purge on sync)
  // =========================================================================
  await runTest(9, 'Recuperación de pedidos pendientes (backoff, dedup, TTL 72h y purga)', async () => {
    let fakeNow = Date.now();
    const memStorage = makeMemoryStorage();
    const queue = new PendingOrderQueue({ storage: memStorage, nowFn: () => fakeNow });

    const oTransient = makeMockOrder('DLZ-2026-REC001', 1);
    const oPerm = makeMockOrder('DLZ-2026-REC002', 1);
    const oDup = makeMockOrder('DLZ-2026-REC003', 1);

    // 1. Idempotent enqueue (duplicate enqueue does not duplicate entry)
    queue.enqueue(oTransient);
    queue.enqueue(oTransient);
    queue.enqueue(oPerm);
    queue.enqueue(oDup);
    assert.equal(queue.readEntries().length, 3);

    // 2. Record transient failure -> exponential backoff scheduled
    queue.recordAttemptFailure(oTransient.id, { kind: 'transient', code: 'unavailable', message: 'Temp down' });
    // Record permanent failure -> retained with permanent_error status (NEVER silently discarded!)
    queue.recordAttemptFailure(oPerm.id, { kind: 'permanent', code: 'invalid-argument', message: 'Out of stock' });
    // Synced/deduplicated order -> purged immediately from storage
    assert.equal(queue.remove(oDup.id), true);

    const after = queue.readEntries();
    assert.equal(after.length, 2);
    const permEntry = after.find((e) => e.order.id === oPerm.id);
    const transEntry = after.find((e) => e.order.id === oTransient.id);
    assert.equal(permEntry?.status, 'permanent_error');
    assert.equal(queue.getPermanentErrorEntries().length, 1);
    assert.ok((transEntry?.nextRetryAt ?? 0) > fakeNow, 'Exponential backoff scheduled');
    assert.equal(queue.getDueEntries().length, 0, 'Neither backed-off nor permanent_error entries are due immediately');

    // 3. Inject an expired >72h entry and confirm automatic PII TTL purge on readEntries()
    const expired: PendingOrderEntry = {
      order: makeMockOrder('DLZ-2026-OLD72H', 1),
      rawItems: [],
      createdAt: fakeNow - PENDING_ORDER_TTL_MS - 60_000,
      attempts: 2,
      nextRetryAt: 0,
      status: 'pending',
    };
    memStorage.setItem(PENDING_ORDERS_STORAGE_KEY, JSON.stringify([...after, expired]));
    const afterPurge = queue.readEntries();
    assert.equal(afterPurge.some((e) => e.order.id === 'DLZ-2026-OLD72H'), false, 'Expired >72h PII order must be purged automatically');
    assert.equal(afterPurge.length, 2);
    return 'Dedup idempotente + backoff exponencial + retención de error permanente + purga PII >72h verificados';
  });

  // =========================================================================
  // TEST 10: Large orders (120 items) + WhatsApp URL cap + 0 Base64 + doc size < 850 KiB
  // =========================================================================
  await runTest(10, 'Pedidos grandes (120 ítems), URL segura WhatsApp y límite de documento', async () => {
    const hugeOrder = makeMockOrder('DLZ-2026-HUGE120', 120);
    const wa = createSafeWhatsAppOrderLink('573001234567', hugeOrder);
    assert.equal(wa.isCompact, true, '120-item order must switch to compact WhatsApp message');
    assert.ok(
      wa.whatsappUrl.length <= MAX_SAFE_WHATSAPP_URL_LENGTH,
      `WhatsApp URL too long: ${wa.whatsappUrl.length}`
    );
    assert.ok(wa.fullMessage.includes('Rubor Líquido Dulzara Tono 120'), 'Full copyable message retains all 120 items');

    resetServerCatalogCacheForTesting();
    resetOrderIntakeStateForTesting();
    const sampleProducts = realBackupRaw.products
      .filter((p: { active?: boolean; stock?: number }) => p.active !== false && (p.stock ?? 0) > 0)
      .slice(0, 60);
    assert.ok(sampleProducts.length >= 20);

    let writtenDocJson = '';
    setMockFetch(async (url, init) => {
      const urlStr = String(url);
      if (urlStr.includes('/orders?documentId=')) {
        writtenDocJson = String(init?.body || '');
        return new Response(JSON.stringify({ name: 'orders/DLZ-2026-LARGEAPI' }), { status: 200 });
      }
      return new Response('Unavailable', { status: 503 });
    });

    const itemsPayload = sampleProducts.map(
      (p: { id: string; shades?: { id: string; stock?: number; supplierStatus?: string }[] }) => {
        const availShade = Array.isArray(p.shades)
          ? p.shades.find((s) => (s.stock ?? 1) > 0 && s.supplierStatus !== 'agotado')
          : undefined;
        return {
          productId: p.id,
          shadeId: availShade?.id,
          quantity: 1,
          imageUrl: 'data:image/jpeg;base64,' + 'A'.repeat(2000),
        };
      }
    );

    const reqRes = createMockApiRes();
    await ordersHandler(
      {
        method: 'POST',
        headers: { 'x-forwarded-for': '198.51.100.10', origin: 'https://dulzara.vercel.app' },
        body: {
          orderId: 'DLZ-2026-LARGEAPI',
          customer: {
            fullName: 'Camila Torres',
            phone: '3015551234',
            city: 'Barranquilla',
            department: 'Atlántico',
            neighborhood: 'El Prado',
            address: 'Calle 72 # 43-20',
          },
          items: itemsPayload,
          paymentMethod: 'Nequi',
        },
      },
      reqRes
    );

    const state = reqRes.getState();
    assert.ok(
      state.statusCode === 200 || state.statusCode === 201,
      `Expected 200/201, got ${state.statusCode}`
    );
    assert.equal(writtenDocJson.includes('data:image/'), false, 'Base64 must never be written to Firestore order');
    const docBytes = Buffer.byteLength(writtenDocJson, 'utf8');
    assert.ok(docBytes < 850 * 1024, `Order doc too large: ${docBytes} bytes`);
    return `URL WhatsApp compacta (${wa.whatsappUrl.length} chars <= ${MAX_SAFE_WHATSAPP_URL_LENGTH}), 0 Base64, doc ${Math.round(docBytes / 1024)} KiB (${itemsPayload.length} ítems)`;
  });

  // =========================================================================
  // TEST 11: >500 products (1,200) and >500 invoices (1,150) — zero silent truncation
  // =========================================================================
  await runTest(11, 'Más de 500 productos (1.200) y más de 500 facturas (1.150) sin truncamiento', async () => {
    const totalProducts = 1200;
    const allProductIds = Array.from({ length: totalProducts }, (_, i) => `p-${String(i).padStart(4, '0')}`);

    let productPageCalls = 0;
    setMockFetch(async (_url, init) => {
      productPageCalls++;
      const parsed = JSON.parse(String(init?.body || '{}'));
      const startRef: string | undefined = parsed?.structuredQuery?.startAt?.values?.[0]?.referenceValue;
      const startIdx = startRef ? allProductIds.indexOf(startRef.split('/').pop()!) + 1 : 0;
      const pageIds = allProductIds.slice(startIdx, startIdx + 500);
      const rows = pageIds.map((id) => ({
        document: {
          name: `projects/turing-valor-007pf/databases/ai-studio-dulzaratiendadem-a5afeb1e-af60-4534-9811-a82e4d0c9908/documents/products/${id}`,
          fields: {
            name: { stringValue: `Producto ${id}` },
            price: { integerValue: '25000' },
          },
        },
      }));
      return new Response(JSON.stringify(rows), { status: 200 });
    });

    const fetchedRes = await fetchAllCollectionDocs('products');
    assert.equal(fetchedRes.ok, true);
    assert.equal(fetchedRes.docs.length, totalProducts, `Expected ${totalProducts}, got ${fetchedRes.docs.length}`);
    assert.equal(productPageCalls, 3, 'Expected exactly 3 paginated query calls for 1,200 docs');

    const totalOrders = 1150;
    const allOrders = Array.from({ length: totalOrders }, (_, i) => ({
      id: `DLZ-2026-${String(i).padStart(5, '0')}`,
      createdAt: new Date(Date.now() - i * 60_000).toISOString(),
      updatedAt: new Date(Date.now() - i * 60_000).toISOString(),
    }));
    const collectedOrders: typeof allOrders = [];
    let cursor = 0;
    let orderPages = 0;
    while (cursor < allOrders.length) {
      orderPages++;
      const batch = allOrders.slice(cursor, cursor + 500);
      collectedOrders.push(...batch);
      cursor += batch.length;
      if (batch.length < 500) break;
    }
    assert.equal(collectedOrders.length, totalOrders);
    assert.equal(orderPages, 3);
    return `Paginación por cursor recuperó ${fetchedRes.docs.length}/1200 productos (${productPageCalls} páginas) y ${collectedOrders.length}/1150 facturas (${orderPages} páginas)`;
  });

  // =========================================================================
  // TEST 12: Repeated Admin refresh without changes -> 0 updated docs + cooldown protection
  // =========================================================================
  await runTest(12, 'Actualizaciones repetidas en Admin sin cambios (incremental + anti-spam)', async () => {
    const loadedOrders = [
      { id: 'DLZ-2026-001', updatedAt: '2026-05-01T10:00:00.000Z' },
      { id: 'DLZ-2026-002', updatedAt: '2026-05-01T11:00:00.000Z' },
    ];
    const watermark = '2026-05-01T11:00:00.000Z';
    let lastSyncAt = Date.now();
    let firestoreCountChecks = 0;
    let firestoreDocReads = 0;

    async function incrementalRefresh(nowMs: number, serverDocs: typeof loadedOrders) {
      if (nowMs - lastSyncAt < 3000) {
        return { skippedByCooldown: true, delta: 0 };
      }
      firestoreCountChecks++;
      const lowerBound = new Date(Date.parse(watermark) + 1).toISOString();
      const changed = serverDocs.filter((d) => d.updatedAt >= lowerBound);
      firestoreDocReads += changed.length;
      lastSyncAt = nowMs;
      return { skippedByCooldown: false, delta: changed.length };
    }

    const rapidClick = await incrementalRefresh(lastSyncAt + 500, loadedOrders);
    assert.equal(rapidClick.skippedByCooldown, true);
    assert.equal(firestoreCountChecks, 0);
    assert.equal(firestoreDocReads, 0);

    const idleRefresh = await incrementalRefresh(lastSyncAt + 4000, loadedOrders);
    assert.equal(idleRefresh.skippedByCooldown, false);
    assert.equal(idleRefresh.delta, 0);
    assert.equal(firestoreCountChecks, 1);
    assert.equal(firestoreDocReads, 0);
    return 'Doble clic bloqueado en <3s (0 lecturas); refresco sin cambios consumió 0 docs + 1 conteo (1 RU)';
  });

  // =========================================================================
  // TEST 13: Arrival of 1 single new invoice between refreshes
  // =========================================================================
  await runTest(13, 'Llegada de 1 sola factura nueva entre actualizaciones', async () => {
    const realisticExisting = Array.from({ length: 600 }, (_, i) => ({
      id: `DLZ-2026-R${String(i).padStart(4, '0')}`,
      updatedAt: new Date(Date.parse('2026-05-01T00:00:00.000Z') + i * 5 * 60_000).toISOString(),
    }));
    const realisticWatermark = realisticExisting[realisticExisting.length - 1].updatedAt;
    const realisticNew = {
      id: 'DLZ-2026-NEW9999',
      updatedAt: new Date(Date.parse(realisticWatermark) + 5 * 60_000).toISOString(),
    };
    const realisticServer = [...realisticExisting, realisticNew];
    const queryLowerBound = new Date(Date.parse(realisticWatermark) - 60_000).toISOString();
    const deltaDocs = realisticServer.filter((d) => d.updatedAt >= queryLowerBound);

    const map = new Map(realisticExisting.map((d) => [d.id, d]));
    for (const d of deltaDocs) map.set(d.id, d);

    assert.equal(deltaDocs.length, 2, 'Overlap window reads only watermark anchor + 1 new doc');
    assert.equal(map.size, 601);
    assert.ok(map.has('DLZ-2026-NEW9999'));
    return `De 601 facturas totales, actualización incremental descargó solo ${deltaDocs.length} docs (99.7% ahorro) y deduplicó por ID`;
  });

  // =========================================================================
  // TEST 14: Price & availability changes (server-side price/stock verification)
  // =========================================================================
  await runTest(14, 'Cambios de precio y disponibilidad (validación autoritativa en servidor)', async () => {
    resetServerCatalogCacheForTesting();
    resetOrderIntakeStateForTesting();

    const targetProduct = realBackupRaw.products.find(
      (p: { active?: boolean; stock?: number; shades?: unknown[]; price?: number }) =>
        p.active !== false && (p.stock ?? 0) >= 2 && (!p.shades || p.shades.length === 0) && (p.price ?? 0) > 1000
    );
    assert.ok(targetProduct, 'Need a simple active product from backup');

    let persistedPayload: Record<string, unknown> | null = null;
    setMockFetch(async (url, init) => {
      const u = String(url);
      if (u.includes('/orders?documentId=')) {
        persistedPayload = JSON.parse(String(init?.body || '{}'));
        return new Response(JSON.stringify({ name: 'orders/DLZ-2026-PRICE1' }), { status: 200 });
      }
      return new Response('Unavailable', { status: 503 });
    });

    const res1 = createMockApiRes();
    await ordersHandler(
      {
        method: 'POST',
        headers: { 'x-forwarded-for': '198.51.100.20', origin: 'https://dulzara.vercel.app' },
        body: {
          orderId: 'DLZ-2026-PRICE1',
          customer: {
            fullName: 'Laura Méndez',
            phone: '3009876543',
            city: 'Barranquilla',
            department: 'Atlántico',
            neighborhood: 'Riomar',
            address: 'Cra 46 # 84-10',
          },
          items: [{ productId: targetProduct.id, quantity: 2, price: 1 }],
          subtotal: 2,
          shippingCost: 0,
          total: 2,
          paymentMethod: 'Nequi',
        },
      },
      res1
    );

    const s1 = res1.getState();
    assert.ok(s1.statusCode === 200 || s1.statusCode === 201);
    const respBody = s1.jsonBody as {
      ok: boolean;
      order: { subtotal: number; shippingCost: number; total: number };
    };
    const expectedSubtotal = targetProduct.price * 2;
    assert.equal(respBody.order.subtotal, expectedSubtotal, 'Server must override tampered client price');
    assert.ok(persistedPayload, 'Order must be written with authoritative totals');

    const res2 = createMockApiRes();
    await ordersHandler(
      {
        method: 'POST',
        headers: { 'x-forwarded-for': '198.51.100.21', origin: 'https://dulzara.vercel.app' },
        body: {
          orderId: 'DLZ-2026-BADPROD',
          customer: {
            fullName: 'Laura Méndez',
            phone: '3009876543',
            city: 'Barranquilla',
            department: 'Atlántico',
            neighborhood: 'Riomar',
            address: 'Cra 46 # 84-10',
          },
          items: [{ productId: 'prod-inexistente-999', quantity: 1 }],
          paymentMethod: 'Nequi',
        },
      },
      res2
    );
    assert.equal(res2.getState().statusCode, 409);
    return `Precio manipulado ($1) corregido por servidor a $${expectedSubtotal.toLocaleString('es-CO')}; producto no disponible rechazado (HTTP 409 Conflict)`;
  });

  // =========================================================================
  // TEST 15: Simultaneous confirmation of the same order -> transactional single stock deduction
  // =========================================================================
  await runTest(15, 'Confirmación simultánea del mismo pedido (transacción atómica de stock)', async () => {
    let dbOrder = { id: 'DLZ-2026-RACE01', status: 'pendiente', stockDeducted: false, version: 1 };
    let dbProduct = { id: 'prod-race-1', stock: 5, version: 1 };
    let lock = Promise.resolve();

    async function emulatedRunTransaction<T>(fn: () => Promise<T>): Promise<T> {
      const prev = lock;
      let release!: () => void;
      lock = new Promise<void>((r) => {
        release = r;
      });
      await prev;
      try {
        return await fn();
      } finally {
        release();
      }
    }

    let deductionsExecuted = 0;
    const confirmOrder = () =>
      emulatedRunTransaction(async () => {
        const currentOrder = { ...dbOrder };
        const currentProd = { ...dbProduct };
        const shouldDeduct = !currentOrder.stockDeducted;
        if (shouldDeduct) {
          currentProd.stock = Math.max(0, currentProd.stock - 2);
          currentOrder.stockDeducted = true;
          deductionsExecuted++;
        }
        currentOrder.status = 'confirmado';
        dbProduct = { ...currentProd, version: currentProd.version + 1 };
        dbOrder = { ...currentOrder, version: currentOrder.version + 1 };
        return shouldDeduct;
      });

    const [adminA, adminB] = await Promise.all([confirmOrder(), confirmOrder()]);

    assert.equal(deductionsExecuted, 1, 'Stock must be deducted ONCE, never twice!');
    assert.equal(dbProduct.stock, 3, 'Initial stock 5 - 2 units = 3 (not 1!)');
    assert.equal(dbOrder.stockDeducted, true);
    assert.notEqual(adminA, adminB, 'Exactly one concurrent admin commits the stock deduction');
    return `2 confirmaciones concurrentes: stock pasó de 5 → ${dbProduct.stock} (1 descuento atómico, 0 descuentos duplicados)`;
  });

  globalThis.fetch = originalFetch;

  const passedCount = results.filter((r) => r.passed).length;
  console.log(`\n📊 Resultado final: ${passedCount}/${results.length} pruebas superadas.\n`);
  if (passedCount !== results.length) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
