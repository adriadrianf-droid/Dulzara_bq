import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ordersHandler, { resetOrderIntakeStateForTesting } from '../../api/orders';
import {
  buildCanonicalOrderSigningPayload,
  signOrderIntegrity,
  verifyOrderIntegrity,
  type IntegrityOrderLike,
} from '../../api/_lib/orderIntegrity';
import { resetServiceAccountCacheForTesting } from '../../api/_lib/serviceAccount';
import { parseClubDulzaraCode } from '../../src/utils/clubCode';
import { compactOrderForIntegrityPayload } from '../../src/services/storeService';
import type { Order } from '../../src/types/store';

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

const sampleProduct =
  backupCatalog.products.find(
    (p) =>
      Number(p.price) > 0 &&
      (String(p.catalogAvailability || '') === 'available' || Number(p.stock || 0) >= 3) &&
      (!Array.isArray(p.shades) || p.shades.length === 0)
  ) || backupCatalog.products.find((p) => Number(p.price) > 0)!;

const sampleShade =
  Array.isArray(sampleProduct.shades) && sampleProduct.shades.length > 0
    ? (sampleProduct.shades as Array<Record<string, unknown>>).find(
        (s) =>
          s.available !== false &&
          (String(sampleProduct.catalogAvailability || '') === 'available' ||
            Number(s.stock || 0) >= 1)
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

describe('orders & Club Dulzara code serverless flows', () => {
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

  it('persists order with Club Dulzara code pass-through (zero coupon reads/writes, zero premature discount, valid HMAC)', async () => {
    process.env.FIREBASE_SERVICE_ACCOUNT_JSON = SAMPLE_SA_JSON;
    process.env.ORDER_INTEGRITY_SECRET = 'test-hmac-secret-123';

    let touchedCouponsCollection = false;
    let commitAttempts = 0;
    let lastCommitHeaders: Record<string, string> = {};
    let lastCommitBody: Record<string, unknown> | null = null;

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/documents/coupons/')) {
        touchedCouponsCollection = true;
        return new Response('Should never read coupons', { status: 500 });
      }
      if (url.includes('oauth2.googleapis.com/token')) {
        return new Response(JSON.stringify({ access_token: 'sa-tok-orders', expires_in: 3600 }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.endsWith(':commit')) {
        commitAttempts += 1;
        lastCommitHeaders = (init?.headers || {}) as Record<string, string>;
        lastCommitBody = JSON.parse(String(init?.body || '{}'));
        return new Response(JSON.stringify({ writeResults: [{}] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response('Unavailable', { status: 503 });
    }) as unknown as typeof fetch;

    const unitPrice = Math.round(Number(sampleProduct.price));
    const res = createMockRes();
    await ordersHandler(
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: {
          orderId: 'DLZ-TEST-CLUB01',
          couponCode: 'canje-ab12cd',
          attribution: {
            utmSource: 'whatsapp',
            utmMedium: 'whatsapp',
            utmCampaign: 'combo-glow',
            hasTtclid: false,
            landingSlug: 'combo-glow',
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
    expect(res.result.json.couponCode).toBe('CANJE-AB12CD');
    expect(res.result.json.order.couponCode).toBe('CANJE-AB12CD');
    expect(res.result.json.order.discount).toBeUndefined();
    expect(res.result.json.order.subtotal).toBe(unitPrice);
    expect(res.result.json.order.total).toBe(
      res.result.json.order.subtotal + res.result.json.order.shippingCost
    );
    expect(res.result.json.order.statusNotes).toContain('[código:CANJE-AB12CD');
    expect(res.result.json.order.attribution).toEqual({
      utmSource: 'whatsapp',
      utmMedium: 'whatsapp',
      utmCampaign: 'combo-glow',
      hasTtclid: false,
      landingSlug: 'combo-glow',
    });

    // Never touched /coupons and only committed a single write (the order itself)
    expect(touchedCouponsCollection).toBe(false);
    expect(commitAttempts).toBe(1);
    expect(lastCommitHeaders.Authorization).toBe('Bearer sa-tok-orders');
    const writes = (lastCommitBody as unknown as { writes: Array<Record<string, unknown>> }).writes;
    expect(writes).toHaveLength(1);

    // Signed integrity tag verifies cleanly both directly and through compactOrderForIntegrityPayload
    expect(verifyOrderIntegrity(res.result.json.order, 'test-hmac-secret-123').verified).toBe(true);
    const compacted = compactOrderForIntegrityPayload(res.result.json.order as Order);
    expect(
      verifyOrderIntegrity(compacted as unknown as IntegrityOrderLike, 'test-hmac-secret-123')
        .verified
    ).toBe(true);
    expect(
      verifyOrderIntegrity(
        { ...res.result.json.order, couponCode: 'TAMPERED-CODE' },
        'test-hmac-secret-123'
      ).status
    ).toBe('tampered');
  });

  it('rejects malformed Club Dulzara codes with HTTP 400', async () => {
    const res = createMockRes();
    await ordersHandler(
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: {
          orderId: 'DLZ-TEST-BADCODE',
          couponCode: 'BAD!!CODE',
          customer: {
            fullName: 'Valeria Gómez',
            phone: '3001112233',
            department: 'Atlántico',
            city: 'Barranquilla',
            address: 'Cra 45 # 80-12',
            neighborhood: 'Alto Prado',
          },
          items: [{ productId: String(sampleProduct.id), quantity: 1 }],
        },
      },
      res
    );
    expect(res.result.statusCode).toBe(400);
    expect(res.result.json.errorCode).toBe('invalid-club-code');
  });

  it('parses Club Dulzara codes cleanly without network calls', () => {
    expect(parseClubDulzaraCode('canje-ab12')?.kind).toBe('canje');
    expect(parseClubDulzaraCode('canje-ab12')?.code).toBe('CANJE-AB12');
    expect(parseClubDulzaraCode('BESTIE-99AA')?.kind).toBe('bestie');
    expect(parseClubDulzaraCode('DUL-7788')?.kind).toBe('dul');
    expect(parseClubDulzaraCode('PROMO-GLOW')?.kind).toBe('reference');
    expect(parseClubDulzaraCode('ab')).toBeNull();
    expect(parseClubDulzaraCode('INVALID!@#')).toBeNull();
  });

  it('preserves v2 orderIntegrity parity across compactOrderForIntegrityPayload for legacy and coded orders', () => {
    const baseOrder: Order = {
      id: 'DLZ-LEGACY-1',
      subtotal: 50000,
      shippingCost: 10000,
      total: 60000,
      status: 'pendiente',
      whatsappSent: false,
      createdAt: '2026-12-25T10:00:00.000Z',
      updatedAt: '2026-12-25T10:00:00.000Z',
      customer: {
        fullName: 'Ana Torres',
        phone: '3001234567',
        department: 'Atlántico',
        city: 'Barranquilla',
        address: 'Calle 72 # 40-10',
        neighborhood: 'El Prado',
      },
      items: [
        {
          productId: 'p1',
          name: 'Gloss',
          quantity: 1,
          price: 50000,
          imageUrl: '',
          variantType: 'tono',
          fulfillmentType: 'stock',
        },
      ],
    };

    const payload = buildCanonicalOrderSigningPayload(baseOrder);
    expect(payload).not.toContain('couponCode');
    expect(payload).not.toContain('discount');

    const tag = signOrderIntegrity(baseOrder, 'secret-abc');
    const signedLegacy = { ...baseOrder, integrityTag: tag };
    expect(
      verifyOrderIntegrity(
        compactOrderForIntegrityPayload(signedLegacy) as unknown as IntegrityOrderLike,
        'secret-abc'
      ).verified
    ).toBe(true);

    // Legacy order with couponCode + discount verifies cleanly through compactOrderForIntegrityPayload
    const legacyDiscountOrder: Order = {
      ...baseOrder,
      couponCode: 'DULZA10',
      discount: 5000,
      total: 55000,
    };
    const discountTag = signOrderIntegrity(legacyDiscountOrder, 'secret-abc');
    const signedDiscountOrder = { ...legacyDiscountOrder, integrityTag: discountTag };
    expect(
      verifyOrderIntegrity(
        compactOrderForIntegrityPayload(signedDiscountOrder) as unknown as IntegrityOrderLike,
        'secret-abc'
      ).verified
    ).toBe(true);
    expect(
      verifyOrderIntegrity({ ...signedDiscountOrder, discount: 25000 }, 'secret-abc').status
    ).toBe('tampered');
  });
});
