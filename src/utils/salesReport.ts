import type { Order, OrderStatus } from '../types/store';

export type ReportRangePreset = 'hoy' | '7d' | '30d' | 'mes' | 'custom';

export interface SalesReportRange {
  preset: ReportRangePreset;
  customStart?: string; // YYYY-MM-DD
  customEnd?: string; // YYYY-MM-DD
}

export interface DailySalesPoint {
  date: string; // YYYY-MM-DD
  label: string;
  sales: number;
  orders: number;
}

export interface ProductSalesEntry {
  productId: string;
  name: string;
  units: number;
  revenue: number;
}

export interface CitySalesEntry {
  city: string;
  orders: number;
  sales: number;
}

export interface SourceSalesEntry {
  source: string;
  orders: number;
  sales: number;
}

export interface CouponSalesEntry {
  code: string;
  orders: number;
  sales: number;
  discounts: number;
}

export interface SalesReportSummary {
  startDateKey: string;
  endDateKey: string;
  confirmedOrders: Order[];
  pendingOrders: Order[];
  totalSales: number;
  orderCount: number;
  averageTicket: number;
  freeShippingOrders: number;
  freeShippingRate: number; // 0..100 rounded to 1 decimal
  totalDiscounts: number;
  pendingCount: number;
  pendingRevenue: number;
  dailySeries: DailySalesPoint[];
  topProducts: ProductSalesEntry[];
  byCity: CitySalesEntry[];
  bySource: SourceSalesEntry[];
  byCoupon: CouponSalesEntry[];
}

const CONFIRMED_STATUSES = new Set<OrderStatus>([
  'confirmado',
  'preparando',
  'enviado',
  'entregado',
]);

/**
 * Formats a Date in local calendar YYYY-MM-DD (or Colombia UTC-5 if desired;
 * uses UTC-5 offset consistently when running in UTC servers/tests).
 */
export function toDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function extractOrderDateKey(createdAt: string): string | null {
  if (!createdAt) return null;
  const parsed = new Date(createdAt);
  if (Number.isNaN(parsed.getTime())) return null;
  return toDateKey(parsed);
}

export function resolveReportDateBounds(
  range: SalesReportRange,
  now: Date = new Date()
): { startKey: string; endKey: string } {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const todayKey = toDateKey(today);

  if (range.preset === 'hoy') {
    return { startKey: todayKey, endKey: todayKey };
  }
  if (range.preset === '7d') {
    const start = new Date(today);
    start.setDate(start.getDate() - 6);
    return { startKey: toDateKey(start), endKey: todayKey };
  }
  if (range.preset === '30d') {
    const start = new Date(today);
    start.setDate(start.getDate() - 29);
    return { startKey: toDateKey(start), endKey: todayKey };
  }
  if (range.preset === 'mes') {
    const start = new Date(today.getFullYear(), today.getMonth(), 1);
    return { startKey: toDateKey(start), endKey: todayKey };
  }

  const startKey =
    range.customStart && /^\d{4}-\d{2}-\d{2}$/.test(range.customStart)
      ? range.customStart
      : todayKey;
  const endKey =
    range.customEnd && /^\d{4}-\d{2}-\d{2}$/.test(range.customEnd)
      ? range.customEnd
      : todayKey;

  return startKey <= endKey
    ? { startKey, endKey }
    : { startKey: endKey, endKey: startKey };
}

export function resolveOrderSourceLabel(order: Order): string {
  const attr = order.attribution;
  if (!attr) return 'Directo';
  if (attr.utmSource) {
    return attr.utmCampaign ? `${attr.utmSource} (${attr.utmCampaign})` : attr.utmSource;
  }
  if (attr.landingSlug) return `Landing: ${attr.landingSlug}`;
  if (attr.hasTtclid) return 'TikTok Ads';
  if (attr.hasFbclid) return 'Meta Ads';
  return 'Directo';
}

function buildDateRangeKeys(startKey: string, endKey: string, maxDays = 90): string[] {
  const [sy, sm, sd] = startKey.split('-').map(Number);
  const [ey, em, ed] = endKey.split('-').map(Number);
  const cursor = new Date(sy, sm - 1, sd);
  const end = new Date(ey, em - 1, ed);
  const keys: string[] = [];
  while (cursor <= end && keys.length < maxDays) {
    keys.push(toDateKey(cursor));
    cursor.setDate(cursor.getDate() + 1);
  }
  return keys;
}

export function aggregateSalesReport(
  orders: Order[],
  range: SalesReportRange,
  now: Date = new Date()
): SalesReportSummary {
  const { startKey, endKey } = resolveReportDateBounds(range, now);

  const confirmedOrders: Order[] = [];
  const pendingOrders: Order[] = [];

  for (const order of orders) {
    const key = extractOrderDateKey(order.createdAt);
    if (!key || key < startKey || key > endKey) continue;
    if (CONFIRMED_STATUSES.has(order.status)) {
      confirmedOrders.push(order);
    } else if (order.status === 'pendiente') {
      pendingOrders.push(order);
    }
  }

  let totalSales = 0;
  let freeShippingOrders = 0;
  let totalDiscounts = 0;

  const dailyMap = new Map<string, { sales: number; orders: number }>();
  const productMap = new Map<string, ProductSalesEntry>();
  const cityMap = new Map<string, CitySalesEntry>();
  const sourceMap = new Map<string, SourceSalesEntry>();
  const couponMap = new Map<string, CouponSalesEntry>();

  for (const order of confirmedOrders) {
    const orderTotal = Number(order.total) || 0;
    const orderDiscount = Math.max(0, Number(order.discount) || 0);
    totalSales += orderTotal;
    totalDiscounts += orderDiscount;
    if (Number(order.shippingCost) === 0) {
      freeShippingOrders += 1;
    }

    const dayKey = extractOrderDateKey(order.createdAt) || startKey;
    const existingDay = dailyMap.get(dayKey) || { sales: 0, orders: 0 };
    existingDay.sales += orderTotal;
    existingDay.orders += 1;
    dailyMap.set(dayKey, existingDay);

    for (const item of order.items || []) {
      const pid = item.productId || item.name;
      const qty = Math.max(0, Number(item.quantity) || 0);
      const rev = (Number(item.price) || 0) * qty;
      const cur = productMap.get(pid) || {
        productId: pid,
        name: item.name || pid,
        units: 0,
        revenue: 0,
      };
      cur.units += qty;
      cur.revenue += rev;
      productMap.set(pid, cur);
    }

    const city = String(order.customer?.city || 'Sin ciudad').trim() || 'Sin ciudad';
    const curCity = cityMap.get(city) || { city, orders: 0, sales: 0 };
    curCity.orders += 1;
    curCity.sales += orderTotal;
    cityMap.set(city, curCity);

    const source = resolveOrderSourceLabel(order);
    const curSrc = sourceMap.get(source) || { source, orders: 0, sales: 0 };
    curSrc.orders += 1;
    curSrc.sales += orderTotal;
    sourceMap.set(source, curSrc);

    if (order.couponCode) {
      const code = order.couponCode.toUpperCase();
      const curCoupon = couponMap.get(code) || { code, orders: 0, sales: 0, discounts: 0 };
      curCoupon.orders += 1;
      curCoupon.sales += orderTotal;
      curCoupon.discounts += orderDiscount;
      couponMap.set(code, curCoupon);
    }
  }

  let pendingRevenue = 0;
  for (const po of pendingOrders) {
    pendingRevenue += Number(po.total) || 0;
  }

  const orderCount = confirmedOrders.length;
  const averageTicket = orderCount > 0 ? Math.round(totalSales / orderCount) : 0;
  const freeShippingRate =
    orderCount > 0 ? Math.round((freeShippingOrders / orderCount) * 1000) / 10 : 0;

  const dateKeys = buildDateRangeKeys(startKey, endKey);
  const dailySeries: DailySalesPoint[] = dateKeys.map((dateKey) => {
    const entry = dailyMap.get(dateKey) || { sales: 0, orders: 0 };
    const [, mm, dd] = dateKey.split('-');
    return {
      date: dateKey,
      label: `${dd}/${mm}`,
      sales: entry.sales,
      orders: entry.orders,
    };
  });

  const topProducts = Array.from(productMap.values())
    .sort((a, b) => b.revenue - a.revenue || b.units - a.units)
    .slice(0, 10);

  const byCity = Array.from(cityMap.values()).sort((a, b) => b.sales - a.sales);
  const bySource = Array.from(sourceMap.values()).sort((a, b) => b.sales - a.sales);
  const byCoupon = Array.from(couponMap.values()).sort((a, b) => b.orders - a.orders || b.sales - a.sales);

  return {
    startDateKey: startKey,
    endDateKey: endKey,
    confirmedOrders,
    pendingOrders,
    totalSales,
    orderCount,
    averageTicket,
    freeShippingOrders,
    freeShippingRate,
    totalDiscounts,
    pendingCount: pendingOrders.length,
    pendingRevenue,
    dailySeries,
    topProducts,
    byCity,
    bySource,
    byCoupon,
  };
}

function escapeCsvCell(val: unknown): string {
  let str = String(val ?? '');
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildSalesReportCsv(orders: Order[]): string {
  const headers = [
    'ID Pedido',
    'Fecha',
    'Estado',
    'Cliente',
    'Ciudad',
    'Subtotal COP',
    'Cupón',
    'Descuento COP',
    'Envío COP',
    'Total COP',
    'Origen',
    'Productos',
  ];
  const rows = orders.map((o) => {
    const productsSummary = (o.items || [])
      .map((it) => `${it.quantity}x ${it.name}`)
      .join(' | ');
    return [
      o.id,
      o.createdAt,
      o.status,
      o.customer?.fullName || '',
      o.customer?.city || '',
      o.subtotal,
      o.couponCode || '',
      o.discount ?? 0,
      o.shippingCost,
      o.total,
      resolveOrderSourceLabel(o),
      productsSummary,
    ]
      .map(escapeCsvCell)
      .join(',');
  });
  return [headers.map(escapeCsvCell).join(','), ...rows].join('\n');
}
