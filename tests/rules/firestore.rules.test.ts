import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

const PROJECT_ID = 'demo-dulzara';
const EMULATOR_HOST = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080';
const BASE_URL = `http://${EMULATOR_HOST}/v1/projects/${PROJECT_ID}/databases/(default)/documents`;

const WHITELISTED_EMAIL = 'dulzara.bq@gmail.com';
const OTHER_EMAIL = 'clienta@example.com';

function b64url(obj: Record<string, unknown>): string {
  return Buffer.from(JSON.stringify(obj), 'utf8').toString('base64url');
}

function makeJwt(claims: {
  uid: string;
  email?: string;
  email_verified?: boolean;
}): string {
  const now = Math.floor(Date.now() / 1000);
  const header = b64url({ alg: 'none', typ: 'JWT' });
  const payload = b64url({
    iss: `https://securetoken.google.com/${PROJECT_ID}`,
    aud: PROJECT_ID,
    sub: claims.uid,
    user_id: claims.uid,
    iat: now,
    exp: now + 3600,
    ...(claims.email !== undefined ? { email: claims.email } : {}),
    ...(claims.email_verified !== undefined ? { email_verified: claims.email_verified } : {}),
  });
  return `${header}.${payload}.`;
}

const SERVER_BOT_UID = 'dvux7O9CqgYhMWCeC277Ztowvfu1';

type AuthKind =
  | 'owner'
  | 'anon'
  | 'customer'
  | 'server_bot'
  | 'admin_email'
  | 'admin_unverified'
  | 'admin_doc';

function authHeaders(kind: AuthKind): Record<string, string> {
  if (kind === 'anon') return {};
  if (kind === 'owner') return { Authorization: 'Bearer owner' };
  if (kind === 'customer') {
    return { Authorization: `Bearer ${makeJwt({ uid: 'cust-1', email: OTHER_EMAIL, email_verified: true })}` };
  }
  if (kind === 'server_bot') {
    return {
      Authorization: `Bearer ${makeJwt({
        uid: SERVER_BOT_UID,
        email: 'bot-pedidos@dulzara.app',
        email_verified: false,
      })}`,
    };
  }
  if (kind === 'admin_email') {
    return {
      Authorization: `Bearer ${makeJwt({
        uid: 'super-1',
        email: WHITELISTED_EMAIL,
        email_verified: true,
      })}`,
    };
  }
  if (kind === 'admin_unverified') {
    return {
      Authorization: `Bearer ${makeJwt({
        uid: 'fake-super-1',
        email: WHITELISTED_EMAIL,
        email_verified: false,
      })}`,
    };
  }
  return {
    Authorization: `Bearer ${makeJwt({ uid: 'doc-admin-1', email: 'team@dulzara.test', email_verified: true })}`,
  };
}

type FsVal =
  | { stringValue: string }
  | { integerValue: string }
  | { doubleValue: number }
  | { booleanValue: boolean }
  | { nullValue: null }
  | { arrayValue: { values: FsVal[] } }
  | { mapValue: { fields: Record<string, FsVal> } };

function encode(val: unknown): FsVal {
  if (val === null) return { nullValue: null };
  if (typeof val === 'string') return { stringValue: val };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    return Number.isInteger(val) ? { integerValue: String(val) } : { doubleValue: val };
  }
  if (Array.isArray(val)) return { arrayValue: { values: val.map(encode) } };
  const fields: Record<string, FsVal> = {};
  for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
    if (v !== undefined) fields[k] = encode(v);
  }
  return { mapValue: { fields } };
}

function toFields(data: Record<string, unknown>): { fields: Record<string, FsVal> } {
  const fields: Record<string, FsVal> = {};
  for (const [k, v] of Object.entries(data)) {
    if (v !== undefined) fields[k] = encode(v);
  }
  return { fields };
}

async function clearDb() {
  const res = await fetch(`http://${EMULATOR_HOST}/emulator/v1/projects/${PROJECT_ID}/databases/(default)/documents`, {
    method: 'DELETE',
  });
  if (!res.ok) throw new Error(`Failed to clear emulator DB: HTTP ${res.status}`);
}

async function fsGet(path: string, auth: AuthKind) {
  return fetch(`${BASE_URL}/${path}`, { method: 'GET', headers: authHeaders(auth) });
}

async function fsList(collection: string, auth: AuthKind) {
  return fetch(`${BASE_URL}/${collection}`, { method: 'GET', headers: authHeaders(auth) });
}

async function fsCreate(collection: string, docId: string, data: Record<string, unknown>, auth: AuthKind) {
  return fetch(`${BASE_URL}/${collection}?documentId=${encodeURIComponent(docId)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders(auth) },
    body: JSON.stringify(toFields(data)),
  });
}

async function fsPatch(path: string, data: Record<string, unknown>, auth: AuthKind) {
  const mask = Object.keys(data)
    .map((k) => `updateMask.fieldPaths=${encodeURIComponent(k)}`)
    .join('&');
  return fetch(`${BASE_URL}/${path}?${mask}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', ...authHeaders(auth) },
    body: JSON.stringify(toFields(data)),
  });
}

async function fsReplace(path: string, data: Record<string, unknown>, auth: AuthKind) {
  return fetch(`${BASE_URL}/${path}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', ...authHeaders(auth) },
    body: JSON.stringify(toFields(data)),
  });
}

async function fsDelete(path: string, auth: AuthKind) {
  return fetch(`${BASE_URL}/${path}`, { method: 'DELETE', headers: authHeaders(auth) });
}

function validProduct(overrides: Record<string, unknown> = {}) {
  return {
    id: 'prod-1',
    name: 'Gloss Dulzara Berry',
    price: 32000,
    stock: 10,
    ...overrides,
  };
}

function validOrder(id = 'order-001', overrides: Record<string, unknown> = {}) {
  return {
    id,
    customer: {
      fullName: 'Camila Pérez',
      phone: '3001234567',
      department: 'Atlántico',
      city: 'Barranquilla',
      address: 'Cra 50 # 70-10',
      neighborhood: 'El Prado',
    },
    items: [
      {
        productId: 'prod-1',
        name: 'Gloss Dulzara Berry',
        price: 32000,
        quantity: 2,
        imageUrl: 'https://res.cloudinary.com/demo/image/upload/gloss.webp',
      },
    ],
    subtotal: 64000,
    shippingCost: 10000,
    total: 74000,
    status: 'pendiente',
    stockDeducted: false,
    whatsappSent: false,
    createdAt: '2026-12-25T12:00:00.000Z',
    updatedAt: '2026-12-25T12:00:00.000Z',
    ...overrides,
  };
}

const NOW = '2026-12-25T12:00:00.000Z';

describe('Firestore security rules (Dulzara)', () => {
  beforeAll(async () => {
    const ping = await fetch(`http://${EMULATOR_HOST}/`).catch(() => null);
    if (!ping) {
      throw new Error(`Firestore emulator is not reachable at ${EMULATOR_HOST}`);
    }
  });

  beforeEach(async () => {
    await clearDb();
    // Seed base records as owner (bypasses rules)
    await fsCreate('admins', 'doc-admin-1', { email: 'team@dulzara.test', role: 'admin', createdAt: NOW, updatedAt: NOW }, 'owner');
    await fsCreate('products', 'prod-1', validProduct(), 'owner');
    await fsCreate(
      'product_inventory',
      'prod-1',
      { productId: 'prod-1', source: 'nuestro_stock', supplierCost: 15000, updatedAt: NOW },
      'owner'
    );
    await fsCreate(
      'categories',
      'cat-rostro',
      { id: 'cat-rostro', name: 'Rostro', slug: 'rostro', order: 1, subcategories: [], createdAt: NOW, updatedAt: NOW },
      'owner'
    );
    await fsCreate(
      'brands',
      'brand-atenea',
      {
        id: 'brand-atenea',
        name: 'Atenea',
        slug: 'atenea',
        logoUrl: 'https://res.cloudinary.com/demo/atenea.webp',
        createdAt: NOW,
        updatedAt: NOW,
      },
      'owner'
    );
    await fsCreate('orders', 'order-seed', validOrder('order-seed'), 'owner');
    await fsCreate('settings', 'store', { brandName: 'Dulzara', freeShippingThreshold: 90000 }, 'owner');
  });

  it('denies read/write on unknown collections by default', async () => {
    expect((await fsGet('unknown_col/doc1', 'anon')).status).toBe(403);
    expect((await fsGet('unknown_col/doc1', 'customer')).status).toBe(403);
    expect((await fsGet('unknown_col/doc1', 'admin_email')).status).toBe(403);
    expect((await fsCreate('unknown_col', 'doc1', { a: 1 }, 'admin_email')).status).toBe(403);
  });

  describe('products', () => {
    it('allows public get and list', async () => {
      expect((await fsGet('products/prod-1', 'anon')).status).toBe(200);
      expect((await fsList('products', 'anon')).status).toBe(200);
    });

    it('restricts writes to verified admins and /admins/{uid}', async () => {
      expect((await fsCreate('products', 'prod-2', validProduct({ id: 'prod-2' }), 'anon')).status).toBe(403);
      expect((await fsCreate('products', 'prod-2', validProduct({ id: 'prod-2' }), 'customer')).status).toBe(403);
      expect((await fsCreate('products', 'prod-2', validProduct({ id: 'prod-2' }), 'admin_unverified')).status).toBe(403);
      expect((await fsCreate('products', 'prod-2', validProduct({ id: 'prod-2' }), 'admin_email')).status).toBe(200);
      expect((await fsCreate('products', 'prod-3', validProduct({ id: 'prod-3' }), 'admin_doc')).status).toBe(200);
      expect((await fsDelete('products/prod-3', 'customer')).status).toBe(403);
      expect((await fsDelete('products/prod-3', 'admin_doc')).status).toBe(200);
    });

    it('rejects private inventory fields on public products', async () => {
      for (const field of ['source', 'supplierStatus', 'supplierCost', 'supplierName', 'physicalStockBackup']) {
        const res = await fsCreate(
          'products',
          `prod-bad-${field}`,
          validProduct({ [field]: 'secret' }),
          'admin_email'
        );
        expect(res.status, `field ${field} must be rejected`).toBe(403);
      }
    });
  });

  describe('product_inventory', () => {
    it('denies anonymous, customer, and unverified admin', async () => {
      expect((await fsGet('product_inventory/prod-1', 'anon')).status).toBe(403);
      expect((await fsList('product_inventory', 'customer')).status).toBe(403);
      expect((await fsGet('product_inventory/prod-1', 'admin_unverified')).status).toBe(403);
    });

    it('allows verified admin and /admins/{uid} CRUD', async () => {
      expect((await fsGet('product_inventory/prod-1', 'admin_email')).status).toBe(200);
      expect((await fsGet('product_inventory/prod-1', 'admin_doc')).status).toBe(200);
      expect(
        (
          await fsCreate(
            'product_inventory',
            'prod-2',
            { productId: 'prod-2', source: 'la_cosmetics', supplierStatus: 'disponible', updatedAt: NOW },
            'admin_email'
          )
        ).status
      ).toBe(200);
    });
  });

  describe('categories & brands', () => {
    it('allows public reads and admin writes while protecting createdAt', async () => {
      expect((await fsGet('categories/cat-rostro', 'anon')).status).toBe(200);
      expect((await fsGet('brands/brand-atenea', 'anon')).status).toBe(200);

      expect(
        (
          await fsReplace(
            'categories/cat-rostro',
            {
              id: 'cat-rostro',
              name: 'Rostro',
              slug: 'rostro',
              order: 1,
              subcategories: [],
              createdAt: '2020-01-01T00:00:00.000Z',
              updatedAt: NOW,
            },
            'admin_email'
          )
        ).status
      ).toBe(403);

      expect(
        (
          await fsReplace(
            'brands/brand-atenea',
            {
              id: 'brand-atenea',
              name: 'Atenea Pro',
              slug: 'atenea',
              logoUrl: 'https://res.cloudinary.com/demo/atenea.webp',
              createdAt: NOW,
              updatedAt: '2026-12-26T00:00:00.000Z',
            },
            'admin_doc'
          )
        ).status
      ).toBe(200);

      expect((await fsDelete('brands/brand-atenea', 'customer')).status).toBe(403);
    });
  });

  describe('orders', () => {
    it('denies non-admin reads, list, updates, and deletes', async () => {
      expect((await fsGet('orders/order-seed', 'anon')).status).toBe(403);
      expect((await fsGet('orders/order-seed', 'customer')).status).toBe(403);
      expect((await fsList('orders', 'customer')).status).toBe(403);
      expect((await fsGet('orders/order-seed', 'admin_unverified')).status).toBe(403);
      expect((await fsPatch('orders/order-seed', { status: 'confirmado' }, 'customer')).status).toBe(403);
      expect((await fsDelete('orders/order-seed', 'customer')).status).toBe(403);
    });

    it('allows admin reads and status updates but forbids altering total/subtotal', async () => {
      expect((await fsGet('orders/order-seed', 'admin_email')).status).toBe(200);
      expect((await fsGet('orders/order-seed', 'admin_doc')).status).toBe(200);
      expect((await fsPatch('orders/order-seed', { status: 'confirmado', updatedAt: NOW }, 'admin_email')).status).toBe(200);
      expect((await fsPatch('orders/order-seed', { total: 1000 }, 'admin_email')).status).toBe(403);
      expect((await fsPatch('orders/order-seed', { subtotal: 1000 }, 'admin_email')).status).toBe(403);
    });

    it('rejects data: base64 images inside orders even for allowed creators', async () => {
      const badOrder = validOrder('order-b64', {
        items: [
          {
            productId: 'prod-1',
            name: 'Gloss',
            price: 32000,
            quantity: 1,
            imageUrl: 'data:image/png;base64,iVBORw0KGgo=',
          },
        ],
        subtotal: 32000,
        shippingCost: 10000,
        total: 42000,
      });
      expect((await fsCreate('orders', 'order-b64', badOrder, 'anon')).status).toBe(403);
      expect((await fsCreate('orders', 'order-b64', badOrder, 'admin_email')).status).toBe(403);
    });

    it('blocks anonymous and non-admin order creation, allows valid admin order creation', async () => {
      const forged = validOrder('order-forged', {
        items: [
          { productId: 'p1', name: 'A', price: 1, quantity: 1, imageUrl: 'https://example.com/a.jpg' },
          { productId: 'p2', name: 'B', price: 1, quantity: 1, imageUrl: 'https://example.com/b.jpg' },
          { productId: 'p3', name: 'C', price: 1, quantity: 1, imageUrl: 'https://example.com/c.jpg' },
        ],
        subtotal: 99999,
        shippingCost: 0,
        total: 99999,
        verificationStatus: 'server_verified',
      });
      expect((await fsCreate('orders', 'order-forged', forged, 'anon')).status).toBe(403);
      expect((await fsCreate('orders', 'order-forged', forged, 'customer')).status).toBe(403);
      expect((await fsCreate('orders', 'order-forged', forged, 'admin_unverified')).status).toBe(403);

      const adminOrder = validOrder('order-admin-ok', {
        couponCode: 'DULZA10',
        discount: 6400,
        shippingCost: 10000,
        total: 67600,
        attribution: {
          utmSource: 'tiktok',
          utmMedium: 'social',
          utmCampaign: 'gloss-viral',
          hasTtclid: true,
          hasFbclid: false,
          landingSlug: 'combo-gloss',
        },
      });
      expect((await fsCreate('orders', 'order-admin-ok', adminOrder, 'admin_email')).status).toBe(200);
      // Immutable coupon/discount/attribution fields cannot be altered on admin update
      expect((await fsPatch('orders/order-admin-ok', { discount: 0 }, 'admin_email')).status).toBe(403);
      expect((await fsPatch('orders/order-admin-ok', { couponCode: 'OTRO10' }, 'admin_email')).status).toBe(403);
      // Mismatched total with discount must be rejected
      const badMath = validOrder('order-bad-math', {
        couponCode: 'DULZA10',
        discount: 6400,
        shippingCost: 10000,
        total: 74000,
      });
      expect((await fsCreate('orders', 'order-bad-math', badMath, 'admin_email')).status).toBe(403);
    });
  });

  describe('order_deletions', () => {
    it('is strictly admin-only', async () => {
      const doc = { orderId: 'order-seed', deletedAt: NOW };
      expect((await fsCreate('order_deletions', 'order-seed', doc, 'anon')).status).toBe(403);
      expect((await fsCreate('order_deletions', 'order-seed', doc, 'customer')).status).toBe(403);
      expect((await fsCreate('order_deletions', 'order-seed', doc, 'admin_email')).status).toBe(200);
      expect((await fsGet('order_deletions/order-seed', 'customer')).status).toBe(403);
      expect((await fsGet('order_deletions/order-seed', 'admin_doc')).status).toBe(200);
    });
  });

  describe('admins', () => {
    it('prevents non-admins from listing or creating admin docs, and forbids deletes', async () => {
      expect((await fsList('admins', 'customer')).status).toBe(403);
      expect((await fsGet('admins/doc-admin-1', 'customer')).status).toBe(403);
      expect((await fsGet('admins/doc-admin-1', 'admin_doc')).status).toBe(200);
      expect(
        (
          await fsCreate(
            'admins',
            'cust-1',
            { email: OTHER_EMAIL, role: 'superadmin', createdAt: NOW, updatedAt: NOW },
            'customer'
          )
        ).status
      ).toBe(403);
      expect(
        (
          await fsCreate(
            'admins',
            'other-uid',
            { email: WHITELISTED_EMAIL, role: 'superadmin', createdAt: NOW, updatedAt: NOW },
            'admin_email'
          )
        ).status
      ).toBe(403);
      expect(
        (
          await fsCreate(
            'admins',
            'super-1',
            { email: WHITELISTED_EMAIL, role: 'superadmin', createdAt: NOW, updatedAt: NOW },
            'admin_email'
          )
        ).status
      ).toBe(200);
      expect((await fsDelete('admins/doc-admin-1', 'admin_email')).status).toBe(403);
    });
  });

  describe('settings', () => {
    it('allows public read and admin-only allowlisted writes', async () => {
      expect((await fsGet('settings/store', 'anon')).status).toBe(200);
      expect((await fsReplace('settings/store', { brandName: 'Hacked' }, 'customer')).status).toBe(403);
      expect((await fsReplace('settings/store', { brandName: 'Dulzara', evilField: 1 }, 'admin_email')).status).toBe(403);
      expect(
        (await fsReplace('settings/store', { brandName: 'Dulzara', freeShippingThreshold: 90000 }, 'admin_email'))
          .status
      ).toBe(200);
    });
  });

  describe('coupons', () => {
    const validCoupon = (code = 'DULZA10', overrides: Record<string, unknown> = {}) => ({
      code,
      type: 'percent',
      value: 10,
      minSubtotal: 50000,
      maxUses: 100,
      usedCount: 0,
      startsAt: '2026-12-01T00:00:00.000Z',
      expiresAt: '2027-01-31T23:59:59.000Z',
      active: true,
      description: '10% de descuento lanzamiento',
      createdAt: NOW,
      updatedAt: NOW,
      ...overrides,
    });

    it('denies all public and customer reads/writes on coupons', async () => {
      await fsCreate('coupons', 'DULZA10', validCoupon('DULZA10'), 'owner');
      expect((await fsGet('coupons/DULZA10', 'anon')).status).toBe(403);
      expect((await fsList('coupons', 'anon')).status).toBe(403);
      expect((await fsGet('coupons/DULZA10', 'customer')).status).toBe(403);
      expect((await fsGet('coupons/DULZA10', 'admin_unverified')).status).toBe(403);
      expect((await fsCreate('coupons', 'HACK50', validCoupon('HACK50'), 'customer')).status).toBe(403);
      expect((await fsDelete('coupons/DULZA10', 'customer')).status).toBe(403);
    });

    it('allows verified admins to CRUD valid coupons and enforces schema bounds', async () => {
      expect((await fsCreate('coupons', 'DULZA10', validCoupon('DULZA10'), 'admin_email')).status).toBe(200);
      expect((await fsGet('coupons/DULZA10', 'admin_doc')).status).toBe(200);
      expect((await fsList('coupons', 'admin_email')).status).toBe(200);
      expect(
        (
          await fsCreate(
            'coupons',
            'ENVIO0',
            validCoupon('ENVIO0', { type: 'free_shipping', value: 0 }),
            'admin_doc'
          )
        ).status
      ).toBe(200);

      // Invalid percent > 90
      expect(
        (await fsCreate('coupons', 'BAD95', validCoupon('BAD95', { type: 'percent', value: 95 }), 'admin_email')).status
      ).toBe(403);
      // free_shipping with non-zero value
      expect(
        (
          await fsCreate(
            'coupons',
            'BADSHIP',
            validCoupon('BADSHIP', { type: 'free_shipping', value: 5000 }),
            'admin_email'
          )
        ).status
      ).toBe(403);
      // lowercase code rejected
      expect(
        (await fsCreate('coupons', 'badcode', validCoupon('badcode'), 'admin_email')).status
      ).toBe(403);
      // doc id != code rejected
      expect(
        (await fsCreate('coupons', 'CODEA', validCoupon('CODEB'), 'admin_email')).status
      ).toBe(403);
      // tampering createdAt on update rejected
      expect(
        (
          await fsReplace(
            'coupons/DULZA10',
            validCoupon('DULZA10', { createdAt: '2020-01-01T00:00:00.000Z' }),
            'admin_email'
          )
        ).status
      ).toBe(403);
      // valid update allowed
      expect(
        (await fsReplace('coupons/DULZA10', validCoupon('DULZA10', { active: false }), 'admin_email')).status
      ).toBe(200);
      expect((await fsDelete('coupons/DULZA10', 'admin_email')).status).toBe(200);
    });
  });

  describe('landings', () => {
    const validLanding = (slug = 'combo-viral', overrides: Record<string, unknown> = {}) => ({
      slug,
      title: 'Combo Gloss Viral TikTok',
      subtitle: 'Lleva 2 favoritos con descuento especial en Barranquilla y Soledad.',
      heroImageUrl: 'https://res.cloudinary.com/demo/image/upload/combo.webp',
      productIds: ['prod-1'],
      couponCode: 'DULZA10',
      ctaText: 'Agregar todo y pedir',
      badgeText: 'Edición TikTok',
      active: true,
      createdAt: NOW,
      updatedAt: NOW,
      ...overrides,
    });

    it('allows public get but denies public list and non-admin writes', async () => {
      await fsCreate('landings', 'combo-viral', validLanding('combo-viral'), 'owner');
      expect((await fsGet('landings/combo-viral', 'anon')).status).toBe(200);
      expect((await fsList('landings', 'anon')).status).toBe(403);
      expect((await fsList('landings', 'customer')).status).toBe(403);
      expect((await fsList('landings', 'admin_email')).status).toBe(200);
      expect((await fsCreate('landings', 'hack-promo', validLanding('hack-promo'), 'customer')).status).toBe(403);
      expect((await fsDelete('landings/combo-viral', 'customer')).status).toBe(403);
    });

    it('enforces landing schema validation for admins', async () => {
      expect((await fsCreate('landings', 'kit-glow', validLanding('kit-glow'), 'admin_email')).status).toBe(200);
      // Reject http:// or data: heroImageUrl
      expect(
        (
          await fsCreate(
            'landings',
            'bad-http',
            validLanding('bad-http', { heroImageUrl: 'http://example.com/a.jpg' }),
            'admin_email'
          )
        ).status
      ).toBe(403);
      expect(
        (
          await fsCreate(
            'landings',
            'bad-data',
            validLanding('bad-data', { heroImageUrl: 'data:image/png;base64,abc' }),
            'admin_email'
          )
        ).status
      ).toBe(403);
      // Reject empty productIds
      expect(
        (await fsCreate('landings', 'bad-prods', validLanding('bad-prods', { productIds: [] }), 'admin_email')).status
      ).toBe(403);
      // Reject invalid couponCode
      expect(
        (await fsCreate('landings', 'bad-cp', validLanding('bad-cp', { couponCode: 'no valido' }), 'admin_email')).status
      ).toBe(403);
      // Protect createdAt on update
      expect(
        (
          await fsReplace(
            'landings/kit-glow',
            validLanding('kit-glow', { createdAt: '2020-01-01T00:00:00.000Z' }),
            'admin_email'
          )
        ).status
      ).toBe(403);
      // Valid update and delete
      expect(
        (await fsReplace('landings/kit-glow', validLanding('kit-glow', { active: false }), 'admin_doc')).status
      ).toBe(200);
      expect((await fsDelete('landings/kit-glow', 'admin_doc')).status).toBe(200);
    });
  });

  describe('server_bot least-privilege access', () => {
    it('allows atomic order creation and coupon usedCount +1 increment, and denies everything else', async () => {
      await fsCreate(
        'coupons',
        'DULZA10',
        {
          code: 'DULZA10',
          type: 'percent',
          value: 10,
          minSubtotal: 0,
          maxUses: 1,
          usedCount: 0,
          active: true,
          createdAt: NOW,
          updatedAt: NOW,
        },
        'owner'
      );

      // Bot can GET a single coupon, but CANNOT list coupons
      expect((await fsGet('coupons/DULZA10', 'server_bot')).status).toBe(200);
      expect((await fsList('coupons', 'server_bot')).status).toBe(403);

      // Bot can execute the exact atomic :commit used by api/orders.ts (create order + increment usedCount by 1)
      const orderFields = toFields({
        id: 'ORD-BOT-1',
        customer: {
          fullName: 'Camila Bot Test',
          phone: '3001234567',
          department: 'Atlántico',
          city: 'Barranquilla',
          address: 'Cra 50 # 70-20',
          neighborhood: 'El Prado',
        },
        items: [
          {
            productId: 'prod-1',
            name: 'Polvo Suelto',
            price: 50000,
            quantity: 1,
            imageUrl: 'https://res.cloudinary.com/demo/image/upload/p.webp',
          },
        ],
        subtotal: 50000,
        couponCode: 'DULZA10',
        discount: 5000,
        shippingCost: 10000,
        total: 55000,
        status: 'pendiente',
        stockDeducted: false,
        whatsappSent: false,
        createdAt: NOW,
        updatedAt: NOW,
      }).fields;

      const commitRes = await fetch(`${BASE_URL}:commit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders('server_bot') },
        body: JSON.stringify({
          writes: [
            {
              update: {
                name: `projects/${PROJECT_ID}/databases/(default)/documents/orders/ORD-BOT-1`,
                fields: orderFields,
              },
              currentDocument: { exists: false },
              updateTransforms: [
                { fieldPath: 'serverUpdatedAt', setToServerValue: 'REQUEST_TIME' },
              ],
            },
            {
              update: {
                name: `projects/${PROJECT_ID}/databases/(default)/documents/coupons/DULZA10`,
                fields: {},
              },
              updateMask: { fieldPaths: [] },
              currentDocument: { exists: true },
              updateTransforms: [
                { fieldPath: 'usedCount', increment: { integerValue: '1' } },
              ],
            },
          ],
        }),
      });
      expect(commitRes.status).toBe(200);

      // Exceeding maxUses (1 -> 2) is denied by firestore.rules
      const overMaxRes = await fetch(`${BASE_URL}:commit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders('server_bot') },
        body: JSON.stringify({
          writes: [
            {
              update: {
                name: `projects/${PROJECT_ID}/databases/(default)/documents/coupons/DULZA10`,
                fields: {},
              },
              updateMask: { fieldPaths: [] },
              currentDocument: { exists: true },
              updateTransforms: [
                { fieldPath: 'usedCount', increment: { integerValue: '1' } },
              ],
            },
          ],
        }),
      });
      expect(overMaxRes.status).toBe(403);

      // Bot CANNOT read/list/update/delete orders
      expect((await fsGet('orders/ORD-BOT-1', 'server_bot')).status).toBe(403);
      expect((await fsList('orders', 'server_bot')).status).toBe(403);
      expect((await fsDelete('orders/ORD-BOT-1', 'server_bot')).status).toBe(403);

      // Bot CANNOT tamper coupon terms, create, or delete coupons
      expect(
        (
          await fsReplace(
            'coupons/DULZA10',
            {
              code: 'DULZA10',
              type: 'percent',
              value: 90,
              minSubtotal: 0,
              maxUses: 999,
              usedCount: 0,
              active: true,
              createdAt: NOW,
              updatedAt: NOW,
            },
            'server_bot'
          )
        ).status
      ).toBe(403);
      expect((await fsDelete('coupons/DULZA10', 'server_bot')).status).toBe(403);

      // Bot CANNOT write products, settings, landings, or admins
      expect((await fsDelete('products/prod-1', 'server_bot')).status).toBe(403);
      expect((await fsDelete('settings/store', 'server_bot')).status).toBe(403);
      expect((await fsList('landings', 'server_bot')).status).toBe(403);
      expect((await fsList('admins', 'server_bot')).status).toBe(403);
    });
  });
});
