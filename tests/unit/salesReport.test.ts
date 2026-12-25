import { describe, expect, it } from 'vitest';
import type { Order } from '../../src/types/store';
import {
  aggregateSalesReport,
  buildSalesReportCsv,
  resolveOrderSourceLabel,
} from '../../src/utils/salesReport';

function makeOrder(overrides: Partial<Order>): Order {
  return {
    id: 'DLZ-1',
    customer: {
      fullName: 'Laura Pérez',
      phone: '3001234567',
      department: 'Atlántico',
      city: 'Barranquilla',
      address: 'Cra 50 # 70-10',
      neighborhood: 'El Prado',
    },
    items: [
      {
        productId: 'p1',
        name: 'Gloss Berry',
        price: 30000,
        quantity: 2,
        imageUrl: '',
      },
    ],
    subtotal: 60000,
    shippingCost: 10000,
    total: 70000,
    status: 'confirmado',
    whatsappSent: true,
    createdAt: '2026-12-25T14:00:00',
    updatedAt: '2026-12-25T14:00:00',
    ...overrides,
  };
}

describe('salesReport aggregation', () => {
  const now = new Date(2026, 11, 25, 18, 0, 0); // Dec 25, 2026

  it('separates confirmed sales from pending orders and calculates KPIs accurately', () => {
    const orders: Order[] = [
      makeOrder({
        id: 'O1',
        status: 'confirmado',
        subtotal: 100000,
        couponCode: 'DULZA10',
        discount: 10000,
        shippingCost: 0,
        total: 90000,
        attribution: { utmSource: 'tiktok', utmCampaign: 'combo-navidad' },
        createdAt: '2026-12-25T10:00:00',
      }),
      makeOrder({
        id: 'O2',
        status: 'entregado',
        customer: {
          fullName: 'Sofía M',
          phone: '3011112233',
          department: 'Atlántico',
          city: 'Soledad',
          address: 'Calle 30 # 10',
          neighborhood: 'Los Robles',
        },
        items: [{ productId: 'p2', name: 'Rubor Crema', price: 45000, quantity: 1, imageUrl: '' }],
        subtotal: 45000,
        shippingCost: 15000,
        total: 60000,
        createdAt: '2026-12-24T12:00:00',
      }),
      makeOrder({
        id: 'O3',
        status: 'pendiente',
        subtotal: 50000,
        shippingCost: 10000,
        total: 60000,
        createdAt: '2026-12-25T15:00:00',
      }),
      makeOrder({
        id: 'O4-OLD',
        status: 'entregado',
        total: 200000,
        createdAt: '2026-11-01T12:00:00',
      }),
    ];

    const report = aggregateSalesReport(orders, { preset: '7d' }, now);
    expect(report.orderCount).toBe(2);
    expect(report.totalSales).toBe(150000);
    expect(report.averageTicket).toBe(75000);
    expect(report.freeShippingOrders).toBe(1);
    expect(report.freeShippingRate).toBe(50);
    expect(report.totalDiscounts).toBe(10000);
    expect(report.pendingCount).toBe(1);
    expect(report.pendingRevenue).toBe(60000);

    expect(report.dailySeries).toHaveLength(7);
    expect(report.topProducts).toHaveLength(2);
    expect(report.topProducts[0].productId).toBe('p1');
    expect(report.byCity.map((c) => c.city)).toEqual(['Barranquilla', 'Soledad']);
    expect(report.byCoupon).toEqual([
      { code: 'DULZA10', orders: 1, sales: 90000, discounts: 10000 },
    ]);
    expect(report.bySource).toEqual([
      { source: 'tiktok (combo-navidad)', orders: 1, sales: 90000 },
      { source: 'Directo', orders: 1, sales: 60000 },
    ]);
  });

  it('resolves attribution labels cleanly and escapes CSV cells against formula injection', () => {
    expect(resolveOrderSourceLabel(makeOrder({ attribution: { hasTtclid: true } }))).toBe(
      'TikTok Ads'
    );
    expect(resolveOrderSourceLabel(makeOrder({ attribution: { landingSlug: 'kit-glow' } }))).toBe(
      'Landing: kit-glow'
    );

    const csv = buildSalesReportCsv([
      makeOrder({
        customer: {
          fullName: '=HYPERLINK("evil"), "Ana"',
          phone: '3001234567',
          department: 'Atlántico',
          city: 'Barranquilla',
          address: 'Calle 1',
          neighborhood: 'Centro',
        },
      }),
    ]);
    expect(csv).toContain(`"'=HYPERLINK(""evil""), ""Ana"""`);
  });
});
