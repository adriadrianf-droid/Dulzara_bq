import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import couponValidateHandler, {
  resetCouponValidateStateForTesting,
} from '../../api/coupon-validate';
import ordersHandler, { resetOrderIntakeStateForTesting } from '../../api/orders';
import {
  buildCanonicalOrderSigningPayload,
  signOrderIntegrity,
  verifyOrderIntegrity,
} from '../../api/_lib/orderIntegrity';
import { resetServiceAccountCacheForTesting } from '../../api/_lib/serviceAccount';

const { privateKey } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
});

const SAMPLE_SA_JSON = JSON.stringify({
  type: 'service_account',
  project_id: 'turing-valor-007pf',
  client_email: 'dulzara-bot@turing-valor-007pf.iam.gserviceaccount.com',
  private_key: privateKey,
  token_uri: 'https://oauth2.googleapis.com/token',
});

const backupCatalog = JSON.parse(
  fs.readFileSync(path.resolve(process.cwd(), 'public/catalog-backup.json'), 'utf8')
) as {
  products: Array<Record<string, unknown>>;
  settings: Record<string, unknown>;
};

const sampleProduct = backupCatalog.products.find(
  (p) =>
    Number(p.price) > 0 &&
    (String(p.catalogAvailability || '') === 'available' || Number(p.stock || 0) >= 3) &&
    (!Array.isArray(p.shades) || p.shades.length === 0)
) || backupCatalog.products.find((p) => Number(p.price) > 0)!;

const sampleShade = Array.isArray(sampleProduct.shades) && sampleProduct.shades.length > 0
  ? (sampleProduct.shades as Array<Record<string, unknown>>).find(
      (s) => s.available !== false && (String(sampleProduct.catalogAvailability || '') === 'available' || Number(s.stock || 0) >= 1)
    )
  : undefined;

function createMockRes() {
  const headers: Record<string, string> = {};
  let statusCode = 200;
  let body = '';
  const res = {
    status(code: number) {
      statusCode = code;
      return res;
    },
    setHeader(name: string, value: string) {
      headers[name.toLowerCase()] = value;
    },
    send(chunk: string) {
      body = chunk;
    },
    get result() {
      return { statusCode, headers, raw: body, json: body ? JSON.parse(body) : null };
    },
  };
  return res;
}

function makeCouponFirestoreDoc(
  code: string,
  fields: {
    type: 'percent' | 'fixed' | 'free_shipping';
    value: number;
    minSubtotal?: number;
    maxUses?: number;
    usedCount?: number;
    startsAt?: string;
    expiresAt?: string;
    active?: boolean;
  },
  updateTime = '2026-12-25T10:00:00.000000Z'
) {
  return {
    name: `projects/turing-valor-007pf/databases/ai-studio-dulzaratiendadem-a5afeb1e-af60-4534-9811-a82e4d0c9908/documents/coupons/${code}`,
    updateTime,
    fields: {
      code: { stringValue: code },
      type: { stringValue: fields.type },
      value: { integerValue: String(fields.value) },
      minSubtotal: { integerValue: String(fields.minSubtotal ?? 0) },
      usedCount: { integerValue: String(fields.usedCount ?? 0) },
      active: { booleanValue: fields.active ?? true },
      ...(fields.maxUses !== undefined ? { maxUses: { integerValue: String(fields.maxUses) } } : {}),
      ...(fields.startsAt ? { startsAt: { stringValue: fields.startsAt } } : {}),
      ...(fields.expiresAt ? { expiresAt: { stringValue: fields.expiresAt } } : {}),
    },
  };
}

describe('orders & coupons serverless flows', () => {
  const originalFetch = globalThis.fetch;
  const originalSa = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  const originalBotEmail = process.env.FIREBASE_SERVER_BOT_EMAIL;
  const originalBotPass = process.env.FIREBASE_SERVER_BOT_PASSWORD;
  const originalSecret = process.env.ORDER_INTEGRITY_SECRET;

  beforeEach(() => {
    delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
    delete process.env.FIREBASE_SERVER_BOT_EMAIL;
    delete process.env.FIREBASE_SERVER_BOT_PASSWORD;
    delete process.env.ORDER_INTEGRITY_SECRET;
    resetServiceAccountCacheForTesting();
    resetCouponValidateStateForTesting();
    resetOrderIntakeStateForTesting();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    if (originalSa === undefined) delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
    else process.env.FIREBASE_SERVICE_ACCOUNT_JSON = originalSa;
    if (originalBotEmail === undefined) delete process.env.FIREBASE_SERVER_BOT_EMAIL;
    else process.env.FIREBASE_SERVER_BOT_EMAIL = originalBotEmail;
    if (originalBotPass === undefined) delete process.env.FIREBASE_SERVER_BOT_PASSWORD;
    else process.env.FIREBASE_SERVER_BOT_PASSWORD = originalBotPass;
    if (originalSecret === undefined) delete process.env.ORDER_INTEGRITY_SECRET;
    else process.env.ORDER_INTEGRITY_SECRET = originalSecret;
    vi.restoreAllMocks();
  });

  it('returns 503 on /api/coupon-validate when service account is not configured', async () => {
    const res = createMockRes();
    await couponValidateHandler(
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: { code: 'DULZA10', subtotal: 50000, city: 'Barranquilla' },
      },
      res
    );
    expect(res.result.statusCode).toBe(503);
    expect(res.result.json.error).toBe('Cupones no disponibles por ahora');
  });

  it('reports health status without leaking credentials on GET /api/orders?health=1', async () => {
    const res1 = createMockRes();
    await ordersHandler({ method: 'GET', url: '/api/orders?health=1', headers: {} }, res1);
    expect(res1.result.statusCode).toBe(200);
    expect(res1.result.json).toEqual({ serviceAccount: false, authMode: 'none' });

    process.env.FIREBASE_SERVER_BOT_EMAIL = 'bot-pedidos@dulzara.app';
    process.env.FIREBASE_SERVER_BOT_PASSWORD = 'strong-password-123';
    const resBot = createMockRes();
    await ordersHandler({ method: 'GET', url: '/api/orders?health=1', headers: {} }, resBot);
    expect(resBot.result.statusCode).toBe(200);
    expect(resBot.result.json).toEqual({ serviceAccount: true, authMode: 'firebase_bot' });

    process.env.FIREBASE_SERVICE_ACCOUNT_JSON = SAMPLE_SA_JSON;
    const res2 = createMockRes();
    await ordersHandler({ method: 'GET', url: '/api/orders?health=1', headers: {} }, res2);
    expect(res2.result.statusCode).toBe(200);
    expect(res2.result.json).toEqual({ serviceAccount: true, authMode: 'service_account' });
  });

  it('validates percent, fixed, free_shipping, expired, not-started, exhausted, and below-min coupons', async () => {
    process.env.FIREBASE_SERVICE_ACCOUNT_JSON = SAMPLE_SA_JSON;

    const docs: Record<string, ReturnType<typeof makeCouponFirestoreDoc>> = {
      PCT10: makeCouponFirestoreDoc('PCT10', { type: 'percent', value: 10, minSubtotal: 50000 }),
      FIX15: makeCouponFirestoreDoc('FIX15', { type: 'fixed', value: 15000, minSubtotal: 40000 }),
      ENVIO0: makeCouponFirestoreDoc('ENVIO0', { type: 'free_shipping', value: 0 }),
      OLD10: makeCouponFirestoreDoc('OLD10', {
        type: 'percent',
        value: 10,
        expiresAt: '2020-01-01T00:00:00.000Z',
      }),
      FUTURE10: makeCouponFirestoreDoc('FUTURE10', {
        type: 'percent',
        value: 10,
        startsAt: '2099-01-01T00:00:00.000Z',
      }),
      FULL10: makeCouponFirestoreDoc('FULL10', {
        type: 'percent',
        value: 10,
        maxUses: 5,
        usedCount: 5,
      }),
    };

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('oauth2.googleapis.com/token')) {
        return new Response(JSON.stringify({ access_token: 'sa-tok-1', expires_in: 3600 }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/documents/coupons/')) {
        const code = decodeURIComponent(url.split('/documents/coupons/')[1].split('?')[0]);
        const doc = docs[code];
        if (!doc) return new Response('Not found', { status: 404 });
        return new Response(JSON.stringify(doc), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      // Force loadServerCatalog to fall back to public/catalog-backup.json cleanly
      return new Response('Unavailable', { status: 503 });
    }) as unknown as typeof fetch;

    // 1. Percent 10% on 95.000 -> discount 9.500 -> net 85.500 (< 90.000 threshold -> shipping applies)
    const rPct = createMockRes();
    await couponValidateHandler(
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: { code: 'pct10', subtotal: 95000, city: 'Barranquilla' },
      },
      rPct
    );
    expect(rPct.result.statusCode).toBe(200);
    expect(rPct.result.json.ok).toBe(true);
    expect(rPct.result.json.pricing.discount).toBe(9500);
    expect(rPct.result.json.pricing.merchandiseNet).toBe(85500);
    expect(rPct.result.json.pricing.shippingCost).toBeGreaterThan(0);

    // 2. Fixed 15.000
    const rFix = createMockRes();
    await couponValidateHandler(
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: { code: 'FIX15', subtotal: 60000, city: 'Soledad' },
      },
      rFix
    );
    expect(rFix.result.statusCode).toBe(200);
    expect(rFix.result.json.pricing.discount).toBe(15000);

    // 3. Free shipping
    const rShip = createMockRes();
    await couponValidateHandler(
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: { code: 'ENVIO0', subtotal: 30000, city: 'Soledad' },
      },
      rShip
    );
    expect(rShip.result.statusCode).toBe(200);
    expect(rShip.result.json.pricing.shippingCost).toBe(0);
    expect(rShip.result.json.pricing.discount).toBe(0);

    // 4. Below minSubtotal
    const rMin = createMockRes();
    await couponValidateHandler(
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: { code: 'PCT10', subtotal: 30000, city: 'Barranquilla' },
      },
      rMin
    );
    expect(rMin.result.statusCode).toBe(400);
    expect(rMin.result.json.error).toContain('Te faltan');

    // 5. Expired
    const rExp = createMockRes();
    await couponValidateHandler(
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: { code: 'OLD10', subtotal: 60000, city: 'Barranquilla' },
      },
      rExp
    );
    expect(rExp.result.statusCode).toBe(400);
    expect(rExp.result.json.error).toBe('Cupón vencido');

    // 6. Not started
    const rFut = createMockRes();
    await couponValidateHandler(
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: { code: 'FUTURE10', subtotal: 60000, city: 'Barranquilla' },
      },
      rFut
    );
    expect(rFut.result.statusCode).toBe(400);
    expect(rFut.result.json.error).toBe('Cupón aún no disponible');

    // 7. Exhausted
    const rExh = createMockRes();
    await couponValidateHandler(
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: { code: 'FULL10', subtotal: 60000, city: 'Barranquilla' },
      },
      rExh
    );
    expect(rExh.result.statusCode).toBe(409);
    expect(rExh.result.json.error).toBe('Cupón agotado');
  });

  it('commits order + atomic coupon usedCount increment with Authorization header and retries once on precondition failure', async () => {
    process.env.FIREBASE_SERVICE_ACCOUNT_JSON = SAMPLE_SA_JSON;
    process.env.ORDER_INTEGRITY_SECRET = 'test-hmac-secret-123';

    let couponReadCount = 0;
    let commitAttempts = 0;
    let lastCommitHeaders: Record<string, string> = {};
    let lastCommitBody: Record<string, unknown> | null = null;

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('oauth2.googleapis.com/token')) {
        return new Response(JSON.stringify({ access_token: 'sa-tok-orders', expires_in: 3600 }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/documents/coupons/DULZA10')) {
        couponReadCount += 1;
        const doc = makeCouponFirestoreDoc(
          'DULZA10',
          { type: 'percent', value: 10, maxUses: 10, usedCount: couponReadCount },
          couponReadCount === 1
            ? '2026-12-25T10:00:00.000000Z'
            : '2026-12-25T10:00:05.000000Z'
        );
        return new Response(JSON.stringify(doc), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.endsWith(':commit')) {
        commitAttempts += 1;
        lastCommitHeaders = (init?.headers || {}) as Record<string, string>;
        lastCommitBody = JSON.parse(String(init?.body || '{}'));
        if (commitAttempts === 1) {
          return new Response(
            JSON.stringify({ error: { status: 'FAILED_PRECONDITION', message: 'updateTime mismatch' } }),
            { status: 400, headers: { 'content-type': 'application/json' } }
          );
        }
        return new Response(JSON.stringify({ writeResults: [{}, {}] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response('Unavailable', { status: 503 });
    }) as unknown as typeof fetch;

    const unitPrice = Math.round(Number(sampleProduct.price));
    const expectedDiscount = Math.floor((unitPrice * 10) / 100);
    const res = createMockRes();
    await ordersHandler(
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: {
          orderId: 'DLZ-TEST-COUPON01',
          couponCode: 'dulza10',
          attribution: {
            utmSource: 'tiktok',
            utmMedium: 'social',
            utmCampaign: 'viral',
            hasTtclid: true,
            landingSlug: 'combo-viral',
            unknownEvilKey: 'drop-me',
          },
          customer: {
            fullName: 'Valeria Gómez',
            phone: '3001112233',
            department: 'Atlántico',
            city: 'Barranquilla',
            address: 'Cra 45 # 80-12',
            neighborhood: 'Alto Prado',
          },
          items: [
            {
              productId: String(sampleProduct.id),
              quantity: 1,
              ...(sampleShade
                ? {
                    selectedShade: {
                      id: String(sampleShade.id),
                      name: String(sampleShade.name),
                      colorHex: String(sampleShade.colorHex || '#E8BFCB'),
                    },
                  }
                : {}),
            },
          ],
        },
      },
      res
    );

    expect(res.result.statusCode).toBe(200);
    expect(res.result.json.ok).toBe(true);
    expect(res.result.json.writeMode).toBe('service_account');
    expect(res.result.json.couponCode).toBe('DULZA10');
    expect(res.result.json.serverDiscount).toBe(expectedDiscount);
    expect(res.result.json.order.attribution).toEqual({
      utmSource: 'tiktok',
      utmMedium: 'social',
      utmCampaign: 'viral',
      hasTtclid: true,
      landingSlug: 'combo-viral',
    });

    // Verified precondition retry happened once
    expect(couponReadCount).toBe(2);
    expect(commitAttempts).toBe(2);
    expect(lastCommitHeaders.Authorization).toBe('Bearer sa-tok-orders');

    const writes = ((lastCommitBody as unknown) as { writes: Array<Record<string, unknown>> })
      .writes;
    expect(writes).toHaveLength(2);
    expect(writes[1].currentDocument).toEqual({ updateTime: '2026-12-25T10:00:05.000000Z' });
    expect(writes[1].updateTransforms).toEqual([
      { fieldPath: 'usedCount', increment: { integerValue: '1' } },
    ]);

    // Signed integrity tag verifies cleanly
    expect(verifyOrderIntegrity(res.result.json.order, 'test-hmac-secret-123').verified).toBe(true);
  });

  it('preserves v2 orderIntegrity backward compatibility for orders without coupons', () => {
    const legacyOrder = {
      id: 'DLZ-LEGACY-1',
      subtotal: 50000,
      shippingCost: 10000,
      total: 60000,
      customer: {
        fullName: 'Ana Torres',
        phone: '3001234567',
        department: 'Atlántico',
        city: 'Barranquilla',
        address: 'Calle 72 # 40-10',
        neighborhood: 'El Prado',
      },
      items: [{ productId: 'p1', quantity: 1, price: 50000 }],
    };

    const payload = buildCanonicalOrderSigningPayload(legacyOrder);
    expect(payload).not.toContain('couponCode');
    expect(payload).not.toContain('discount');

    const tag = signOrderIntegrity(legacyOrder, 'secret-abc');
    expect(verifyOrderIntegrity({ ...legacyOrder, integrityTag: tag }, 'secret-abc').verified).toBe(true);

    // With coupon present, tampering discount invalidates HMAC
    const couponOrder = {
      ...legacyOrder,
      couponCode: 'DULZA10',
      discount: 5000,
      total: 55000,
    };
    const couponTag = signOrderIntegrity(couponOrder, 'secret-abc');
    expect(verifyOrderIntegrity({ ...couponOrder, integrityTag: couponTag }, 'secret-abc').verified).toBe(true);
    expect(
      verifyOrderIntegrity({ ...couponOrder, discount: 25000, integrityTag: couponTag }, 'secret-abc').status
    ).toBe('tampered');
  });
});
