import fs from 'node:fs';
import path from 'node:path';
import { test as base, expect } from '@playwright/test';
import { computeOrderPricing } from '../api/_lib/pricing';

const backupCatalog = JSON.parse(
  fs.readFileSync(path.resolve(process.cwd(), 'public/catalog-backup.json'), 'utf8')
) as {
  products: Array<Record<string, unknown>>;
  brands: Array<Record<string, unknown>>;
  categories: Array<Record<string, unknown>>;
  settings: Record<string, unknown>;
};

export const E2E_CATALOG = backupCatalog;

export const E2E_PURCHASABLE_PRODUCTS = backupCatalog.products.filter((p) => {
  if (p.isActive === false) return false;
  const avail = String(p.catalogAvailability || '');
  if (avail === 'unavailable' || avail === 'out_of_stock') return false;
  const price = Number(p.price || 0);
  if (!Number.isFinite(price) || price <= 0) return false;
  const shades = Array.isArray(p.shades) ? (p.shades as Array<Record<string, unknown>>) : [];
  if (avail === 'available') return true;
  if (shades.length > 0) return shades.some((s) => Number(s.stock || 0) > 0);
  return Number(p.stock || 0) > 0;
});

export interface E2ESafetyTracker {
  orderRequests: Array<Record<string, unknown>>;
  couponRequests: Array<Record<string, unknown>>;
  requestedScripts: string[];
  openedWhatsappUrls: string[];
}

export const test = base.extend<{ safety: E2ESafetyTracker }>({
  safety: async ({ page }, use) => {
    const tracker: E2ESafetyTracker = {
      orderRequests: [],
      couponRequests: [],
      requestedScripts: [],
      openedWhatsappUrls: [],
    };

    // Stub window.open so WhatsApp handoffs never navigate away or trigger external apps
    await page.addInitScript(() => {
      const opened: string[] = [];
      (window as unknown as { __dulzaraOpenedUrls?: string[] }).__dulzaraOpenedUrls = opened;
      window.open = ((url?: string | URL) => {
        opened.push(String(url || ''));
        return null;
      }) as typeof window.open;
    });

    // Track script requests (used to assert /promo/:slug never loads vendor-firebase)
    page.on('request', (req) => {
      if (req.resourceType() === 'script') {
        tracker.requestedScripts.push(req.url());
      }
    });

    // Block external WhatsApp navigation completely
    await page.route(/^https?:\/\/(wa\.me|api\.whatsapp\.com)\/.*/i, async (route) => {
      tracker.openedWhatsappUrls.push(route.request().url());
      await route.abort();
    });

    // Serve local catalog snapshot for /api/catalog so E2E is fast & deterministic
    // (In-memory stock bump for already-purchasable items allows deterministic $90k threshold testing)
    const e2eProducts = backupCatalog.products.map((p) => {
      const shades = Array.isArray(p.shades)
        ? (p.shades as Array<Record<string, unknown>>).map((s) => ({
            ...s,
            stock: Number(s.stock || 0) > 0 ? Math.max(20, Number(s.stock)) : s.stock,
          }))
        : p.shades;
      return {
        ...p,
        stock: Number(p.stock || 0) > 0 ? Math.max(20, Number(p.stock)) : p.stock,
        shades,
      };
    });

    await page.route('**/api/catalog**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          ok: true,
          stale: false,
          source: 'e2e-backup',
          ...backupCatalog,
          products: e2eProducts,
        }),
      });
    });

    // Mock /api/coupon-validate safely
    await page.route('**/api/coupon-validate**', async (route) => {
      const body = (route.request().postDataJSON?.() || {}) as {
        code?: string;
        subtotal?: number;
        city?: string;
      };
      tracker.couponRequests.push(body);
      const code = String(body.code || '').trim().toUpperCase();
      const subtotal = Number(body.subtotal || 0);
      const city = String(body.city || 'Barranquilla');

      if (code === 'DULZA10') {
        const coupon = {
          kind: 'coupon' as const,
          code: 'DULZA10',
          type: 'percent' as const,
          value: 10,
          minSubtotal: 0,
        };
        const pricing = computeOrderPricing({
          subtotal,
          city,
          settings: backupCatalog.settings,
          coupon,
        });
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ ok: true, coupon, pricing }),
        });
        return;
      }

      if (code === 'ENVIOGRATIS') {
        const coupon = {
          kind: 'coupon' as const,
          code: 'ENVIOGRATIS',
          type: 'free_shipping' as const,
          value: 0,
          minSubtotal: 0,
        };
        const pricing = computeOrderPricing({
          subtotal,
          city,
          settings: backupCatalog.settings,
          coupon,
        });
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ ok: true, coupon, pricing }),
        });
        return;
      }

      await route.fulfill({
        status: 404,
        contentType: 'application/json',
        body: JSON.stringify({ ok: false, errorCode: 'coupon-not-found', error: 'Cupón no válido' }),
      });
    });

    // Mock /api/orders safely — NEVER persist real orders
    await page.route('**/api/orders**', async (route) => {
      if (route.request().method() === 'GET') {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ serviceAccount: true }),
        });
        return;
      }
      const body = (route.request().postDataJSON?.() || {}) as Record<string, unknown>;
      tracker.orderRequests.push(body);
      const subtotal = Number(body.clientQuotedSubtotal || 50000);
      const total = Number(body.clientQuotedTotal || subtotal);
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          ok: true,
          orderId: String(body.orderId || 'DLZ-MOCK-001'),
          persisted: true,
          deduplicated: false,
          remoteBackupSent: false,
          writeMode: 'service_account',
          verificationStatus: 'server_verified',
          priceMismatch: false,
          serverSubtotal: subtotal,
          serverTotal: total,
        }),
      });
    });

    // Safety guard on Firestore REST:
    // - ALWAYS abort non-GET writes (POST/PATCH/PUT/DELETE)
    // - Serve mock landing document for GET /landings/combo-viral
    // - Abort other Firestore reads so tests never hit live quota
    await page.route('https://firestore.googleapis.com/**', async (route) => {
      const method = route.request().method().toUpperCase();
      const url = route.request().url();
      if (method !== 'GET') {
        await route.abort();
        return;
      }
      if (url.includes('/documents/landings/combo-viral')) {
        const comboIds = E2E_PURCHASABLE_PRODUCTS.slice(0, 2).map((p) => String(p.id));
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            name: 'projects/turing-valor-007pf/databases/default/documents/landings/combo-viral',
            fields: {
              slug: { stringValue: 'combo-viral' },
              title: { stringValue: 'Combo Glow Viral TikTok' },
              subtitle: {
                stringValue: 'Los 2 favoritos virales de Dulzara con cupón DULZA10 incluido.',
              },
              heroImageUrl: {
                stringValue: 'https://dulzara.vercel.app/assets/aistudio/dulzara_hero_current.webp',
              },
              productIds: {
                arrayValue: {
                  values: comboIds.map((id) => ({ stringValue: id })),
                },
              },
              couponCode: { stringValue: 'DULZA10' },
              ctaText: { stringValue: 'Agregar todo y pedir' },
              badgeText: { stringValue: 'Viral en TikTok' },
              active: { booleanValue: true },
              createdAt: { stringValue: '2026-12-25T10:00:00.000Z' },
              updatedAt: { stringValue: '2026-12-25T10:00:00.000Z' },
            },
          }),
        });
        return;
      }
      await route.abort();
    });

    await use(tracker);

    const openedFromWindow = await page
      .evaluate(() => (window as unknown as { __dulzaraOpenedUrls?: string[] }).__dulzaraOpenedUrls || [])
      .catch(() => []);
    tracker.openedWhatsappUrls.push(...openedFromWindow);
  },
});

export { expect };
