import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import seoPageHandler from '../../api/seo-page';
import llmsHandler, { resetLlmsCacheForTesting } from '../../api/llms';
import { SEMANTIC_HUB_LIST } from '../../api/_lib/seoAeoContent';
import { auditHtmlDocument } from '../../scripts/seo-live-audit';

const backupCatalog = JSON.parse(
  fs.readFileSync(path.resolve(process.cwd(), 'public/catalog-backup.json'), 'utf8')
) as {
  products: Array<Record<string, unknown>>;
  brands: Array<Record<string, unknown>>;
  categories: Array<Record<string, unknown>>;
};

const vercelConfig = JSON.parse(
  fs.readFileSync(path.resolve(process.cwd(), 'vercel.json'), 'utf8')
) as {
  rewrites: Array<{
    source: string;
    destination: string;
    has?: Array<{ type: string; key: string; value: string }>;
  }>;
};

function toSlug(text: string): string {
  return String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}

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
      return { statusCode, headers, body };
    },
  };
  return res;
}

describe('SEO / AEO / GEO SSR handler & llms.txt', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    resetLlmsCacheForTesting();
    // Force clean fallback to local public/catalog-backup.json without live network calls
    globalThis.fetch = vi.fn(async () => new Response('offline', { status: 503 })) as unknown as typeof fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('routes Googlebot and GPTBot to /api/seo-page in vercel.json', () => {
    const homeRule = vercelConfig.rewrites.find(
      (r) => r.source === '/' && r.destination === '/api/seo-page?path=/'
    );
    expect(homeRule).toBeDefined();
    const regex = new RegExp(homeRule!.has![0].value);
    expect(regex.test('Googlebot/2.1 (+http://www.google.com/bot.html)')).toBe(true);
    expect(regex.test('GPTBot/1.0')).toBe(true);
    expect(regex.test('OAI-SearchBot/1.0')).toBe(true);
    expect(regex.test('ClaudeBot/1.0')).toBe(true);
    expect(regex.test('PerplexityBot/1.0')).toBe(true);
  });

  it('renders valid SSR HTML + JSON-LD for core pages, categories, brands, and every semantic hub', async () => {
    const isPurchasable = (p: Record<string, unknown>) => {
      if (p.isActive === false) return false;
      const avail = String(p.catalogAvailability || '');
      if (avail === 'unavailable' || avail === 'out_of_stock') return false;
      const shades = Array.isArray(p.shades) ? (p.shades as Array<Record<string, unknown>>) : [];
      if (avail === 'available') return true;
      if (shades.length > 0) return shades.some((s) => Number(s.stock || 0) > 0);
      return Number(p.stock || 0) > 0;
    };
    const purchasable = backupCatalog.products.filter(isPurchasable);
    const activeCat = backupCatalog.categories.find((c) =>
      purchasable.some(
        (p) => String(p.category || '').toLowerCase() === String(c.name || '').toLowerCase()
      )
    );
    const activeBrand = backupCatalog.brands.find((b) =>
      purchasable.some((p) => Boolean(p.isRecognizedBrand) && String(p.brandId || '') === String(b.id || ''))
    );
    const firstCatSlug = activeCat ? toSlug(String(activeCat.slug || activeCat.name)) : 'rostro';
    const firstBrandSlug = activeBrand ? toSlug(String(activeBrand.slug || activeBrand.name)) : null;

    const routes = [
      '/',
      '/catalogo',
      '/categorias',
      `/categorias/${firstCatSlug}`,
      '/marcas',
      ...(firstBrandSlug ? [`/marcas/${firstBrandSlug}`] : []),
      ...SEMANTIC_HUB_LIST.map((h) => h.path),
    ];

    for (const routePath of routes) {
      const res = createMockRes();
      await seoPageHandler(
        {
          method: 'GET',
          query: { path: routePath },
          url: `/api/seo-page?path=${encodeURIComponent(routePath)}`,
        },
        res
      );
      const audit = auditHtmlDocument(
        `https://dulzara.vercel.app${routePath}`,
        res.result.body,
        res.result.statusCode,
        'Googlebot'
      );
      expect(audit.issues, `Route ${routePath} issues: ${audit.issues.join('; ')}`).toEqual([]);
    }
  });

  it('renders complete Product/ProductGroup JSON-LD (COP, availability, shippingDetails, returnPolicy) for EVERY product in catalog-backup.json', async () => {
    const purchasableProducts = backupCatalog.products.filter((p) => {
      if (p.isActive === false) return false;
      const avail = String(p.catalogAvailability || '');
      if (avail === 'unavailable' || avail === 'out_of_stock') return false;
      const shades = Array.isArray(p.shades) ? (p.shades as Array<Record<string, unknown>>) : [];
      if (avail === 'available') return true;
      if (shades.length > 0) return shades.some((s) => Number(s.stock || 0) > 0);
      return Number(p.stock || 0) > 0;
    });

    expect(purchasableProducts.length).toBeGreaterThan(10);

    for (const prod of purchasableProducts) {
      const slug = toSlug(String(prod.slug || prod.name || prod.id));
      const routePath = `/productos/${slug}`;
      const res = createMockRes();
      await seoPageHandler(
        {
          method: 'GET',
          query: { path: routePath },
          url: `/api/seo-page?path=${encodeURIComponent(routePath)}`,
        },
        res
      );
      const audit = auditHtmlDocument(
        `https://dulzara.vercel.app${routePath}`,
        res.result.body,
        res.result.statusCode,
        'Googlebot'
      );
      expect(audit.issues, `Product ${routePath} issues: ${audit.issues.join('; ')}`).toEqual([]);
    }
  });

  it('serves /llms.txt and /llms-full.txt with COP prices and availability', async () => {
    const resSummary = createMockRes();
    await llmsHandler({ method: 'GET', query: { mode: 'summary' }, url: '/llms.txt' }, resSummary);
    expect(resSummary.result.statusCode).toBe(200);
    expect(resSummary.result.body).toContain('Dulzara');
    expect(resSummary.result.body).toContain('COP');

    const resFull = createMockRes();
    await llmsHandler({ method: 'GET', query: { mode: 'full' }, url: '/llms-full.txt' }, resFull);
    expect(resFull.result.statusCode).toBe(200);
    expect(resFull.result.body).toContain('COP');
    expect(resFull.result.body).toMatch(/Estado:\s*(En stock|Disponible)/);
  });
});
