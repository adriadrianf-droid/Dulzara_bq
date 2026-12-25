import React, { useMemo, useState } from 'react';
import {
  BarChart3,
  Download,
  TrendingUp,
  ShoppingBag,
  Truck,
  Tag,
  Clock,
  RefreshCw,
} from 'lucide-react';
import type { Order } from '../types/store';
import { formatCOP } from '../utils/formatters';
import {
  aggregateSalesReport,
  buildSalesReportCsv,
  toDateKey,
  type ReportRangePreset,
} from '../utils/salesReport';

interface AdminReportsTabProps {
  orders: Order[];
  hasLoadedOrders: boolean;
  onLoadOrders?: () => Promise<void>;
  onShowFeedback?: (message: string) => void;
}

const PRESET_OPTIONS: { key: ReportRangePreset; label: string }[] = [
  { key: 'hoy', label: 'Hoy' },
  { key: '7d', label: '7 días' },
  { key: '30d', label: '30 días' },
  { key: 'mes', label: 'Este mes' },
  { key: 'custom', label: 'Personalizado' },
];

export const AdminReportsTab: React.FC<AdminReportsTabProps> = ({
  orders,
  hasLoadedOrders,
  onLoadOrders,
  onShowFeedback,
}) => {
  const todayKey = toDateKey(new Date());
  const [preset, setPreset] = useState<ReportRangePreset>('30d');
  const [customStart, setCustomStart] = useState<string>(todayKey);
  const [customEnd, setCustomEnd] = useState<string>(todayKey);
  const [loadingOrders, setLoadingOrders] = useState(false);

  const report = useMemo(
    () =>
      aggregateSalesReport(orders, {
        preset,
        customStart,
        customEnd,
      }),
    [orders, preset, customStart, customEnd]
  );

  const maxDailySales = useMemo(
    () => Math.max(1, ...report.dailySeries.map((d) => d.sales)),
    [report.dailySeries]
  );

  const handleLoadOrders = async () => {
    if (!onLoadOrders || loadingOrders) return;
    setLoadingOrders(true);
    try {
      await onLoadOrders();
    } finally {
      setLoadingOrders(false);
    }
  };

  const handleExportCsv = () => {
    const csv = buildSalesReportCsv([...report.confirmedOrders, ...report.pendingOrders]);
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `dulzara-ventas-${report.startDateKey}_a_${report.endDateKey}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    onShowFeedback?.('Reporte CSV exportado correctamente.');
  };

  if (!hasLoadedOrders) {
    return (
      <div className="bg-[#FFFDFB] border border-[#DEC0CA]/55 rounded-2xl p-8 text-center space-y-3">
        <div className="w-12 h-12 rounded-2xl bg-[#F7ECEF] text-[#A84B68] flex items-center justify-center mx-auto">
          <BarChart3 className="w-6 h-6" />
        </div>
        <h3 className="text-base font-serif-brand font-semibold text-[#592B40]">
          Carga las facturas para ver los reportes de ventas
        </h3>
        <p className="text-xs text-[#7A4E63] max-w-md mx-auto">
          Para proteger tu cuota de lecturas en Firestore, los pedidos solo se cargan cuando lo solicitas.
        </p>
        {onLoadOrders && (
          <button
            type="button"
            disabled={loadingOrders}
            onClick={() => void handleLoadOrders()}
            className="btn-dulzara-primary inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold rounded-xl cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`w-4 h-4 ${loadingOrders ? 'animate-spin' : ''}`} />
            <span>{loadingOrders ? 'Cargando pedidos...' : 'Cargar pedidos y generar reporte'}</span>
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Range selector + CSV export */}
      <div className="bg-[#FFFDFB] border border-[#DEC0CA]/55 rounded-2xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {PRESET_OPTIONS.map((opt) => (
            <button
              key={opt.key}
              type="button"
              onClick={() => setPreset(opt.key)}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                preset === opt.key
                  ? 'bg-[#A84B68] text-white shadow-xs'
                  : 'bg-[#F7ECEF] text-[#592B40] hover:bg-[#EFE0E5]'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {preset === 'custom' && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <input
                type="date"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                aria-label="Fecha inicial"
                className="px-2.5 py-1.5 rounded-xl border border-[#DEC0CA]/65 bg-[#FFFDFB] text-[#592B40]"
              />
              <span className="text-[#7A4E63]">a</span>
              <input
                type="date"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                aria-label="Fecha final"
                className="px-2.5 py-1.5 rounded-xl border border-[#DEC0CA]/65 bg-[#FFFDFB] text-[#592B40]"
              />
            </div>
          )}

          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl border border-[#DEC0CA]/70 bg-[#FBF5F7] hover:bg-[#F7ECEF] text-xs font-semibold text-[#592B40] cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-[#A84B68]" />
            <span>Exportar CSV</span>
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="bg-[#FFFDFB] border border-[#DEC0CA]/55 rounded-2xl p-4 space-y-1">
          <div className="flex items-center justify-between text-[11px] font-semibold text-[#7A4E63]">
            <span>Ventas confirmadas</span>
            <TrendingUp className="w-4 h-4 text-[#A84B68]" />
          </div>
          <p className="text-xl font-bold text-[#592B40] tabular-nums">{formatCOP(report.totalSales)}</p>
          <p className="text-[11px] text-[#7A4E63]">
            {report.startDateKey} → {report.endDateKey}
          </p>
        </div>

        <div className="bg-[#FFFDFB] border border-[#DEC0CA]/55 rounded-2xl p-4 space-y-1">
          <div className="flex items-center justify-between text-[11px] font-semibold text-[#7A4E63]">
            <span>Pedidos confirmados</span>
            <ShoppingBag className="w-4 h-4 text-[#A84B68]" />
          </div>
          <p className="text-xl font-bold text-[#592B40] tabular-nums">{report.orderCount}</p>
          <p className="text-[11px] text-[#7A4E63]">
            Ticket promedio: <strong className="text-[#592B40]">{formatCOP(report.averageTicket)}</strong>
          </p>
        </div>

        <div className="bg-[#FFFDFB] border border-[#DEC0CA]/55 rounded-2xl p-4 space-y-1">
          <div className="flex items-center justify-between text-[11px] font-semibold text-[#7A4E63]">
            <span>Envío gratis</span>
            <Truck className="w-4 h-4 text-[#215B44]" />
          </div>
          <p className="text-xl font-bold text-[#215B44] tabular-nums">{report.freeShippingRate}%</p>
          <p className="text-[11px] text-[#7A4E63]">
            {report.freeShippingOrders} de {report.orderCount} pedidos
          </p>
        </div>

        <div className="bg-[#FFFDFB] border border-[#DEC0CA]/55 rounded-2xl p-4 space-y-1">
          <div className="flex items-center justify-between text-[11px] font-semibold text-[#7A4E63]">
            <span>Descuentos otorgados</span>
            <Tag className="w-4 h-4 text-[#A84B68]" />
          </div>
          <p className="text-xl font-bold text-[#A84B68] tabular-nums">{formatCOP(report.totalDiscounts)}</p>
          <p className="text-[11px] text-[#7A4E63]">
            {report.byCoupon.reduce((s, c) => s + c.orders, 0)} pedidos con código
          </p>
        </div>

        <div className="bg-[#FFF6E5]/70 border border-[#C88A2E]/35 rounded-2xl p-4 space-y-1">
          <div className="flex items-center justify-between text-[11px] font-semibold text-[#6B4408]">
            <span>Pendientes (aparte)</span>
            <Clock className="w-4 h-4 text-[#C88A2E]" />
          </div>
          <p className="text-xl font-bold text-[#6B4408] tabular-nums">{report.pendingCount}</p>
          <p className="text-[11px] text-[#6B4408]/80 tabular-nums">
            Potencial: {formatCOP(report.pendingRevenue)}
          </p>
        </div>
      </div>

      {/* Daily Sales Pure SVG/CSS Bar Chart */}
      <div className="bg-[#FFFDFB] border border-[#DEC0CA]/55 rounded-2xl p-4 sm:p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-serif-brand font-semibold text-[#592B40]">
              Ventas diarias confirmadas
            </h3>
            <p className="text-[11px] text-[#7A4E63]">
              Confirmado, preparando, enviado y entregado
            </p>
          </div>
          <span className="text-xs font-semibold text-[#A84B68] tabular-nums">
            Pico: {formatCOP(Math.max(0, ...report.dailySeries.map((d) => d.sales)))}
          </span>
        </div>

        {report.dailySeries.length === 0 ? (
          <p className="text-xs text-[#7A4E63] py-6 text-center">Sin datos en este rango.</p>
        ) : (
          <div className="overflow-x-auto pb-2">
            <svg
              viewBox={`0 0 ${Math.max(320, report.dailySeries.length * 36)} 170`}
              className="w-full min-w-[320px] h-44"
              role="img"
              aria-label="Gráfico de barras de ventas diarias"
            >
              {report.dailySeries.map((point, idx) => {
                const barWidth = 20;
                const gap = 36;
                const x = idx * gap + 12;
                const height = point.sales > 0 ? Math.max(6, Math.round((point.sales / maxDailySales) * 115)) : 2;
                const y = 132 - height;
                const showLabel =
                  report.dailySeries.length <= 12 ||
                  idx === 0 ||
                  idx === report.dailySeries.length - 1 ||
                  idx % Math.ceil(report.dailySeries.length / 8) === 0;
                return (
                  <g key={point.date}>
                    <rect
                      x={x}
                      y={y}
                      width={barWidth}
                      height={height}
                      rx={5}
                      fill={point.sales > 0 ? '#A84B68' : '#EFE0E5'}
                    >
                      <title>{`${point.date}: ${formatCOP(point.sales)} (${point.orders} pedidos)`}</title>
                    </rect>
                    {showLabel && (
                      <text
                        x={x + barWidth / 2}
                        y={152}
                        textAnchor="middle"
                        fontSize="9"
                        fill="#7A4E63"
                      >
                        {point.label}
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>
          </div>
        )}
      </div>

      {/* Breakdowns Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Top 10 Products */}
        <div className="bg-[#FFFDFB] border border-[#DEC0CA]/55 rounded-2xl p-4 sm:p-5 space-y-3">
          <h3 className="text-sm font-serif-brand font-semibold text-[#592B40]">
            Top 10 productos más vendidos
          </h3>
          {report.topProducts.length === 0 ? (
            <p className="text-xs text-[#7A4E63]">No hay ventas confirmadas en este período.</p>
          ) : (
            <div className="divide-y divide-[#DEC0CA]/35 text-xs">
              {report.topProducts.map((p, idx) => (
                <div key={p.productId} className="py-2 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-5 h-5 rounded-full bg-[#F7ECEF] text-[#A84B68] text-[10px] font-bold flex items-center justify-center shrink-0">
                      {idx + 1}
                    </span>
                    <span className="font-medium text-[#592B40] truncate">{p.name}</span>
                  </div>
                  <div className="text-right shrink-0 tabular-nums">
                    <span className="font-bold text-[#592B40] block">{formatCOP(p.revenue)}</span>
                    <span className="text-[10.5px] text-[#7A4E63]">{p.units} uds</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* City, Source & Codes */}
        <div className="space-y-4">
          <div className="bg-[#FFFDFB] border border-[#DEC0CA]/55 rounded-2xl p-4 sm:p-5 space-y-2.5">
            <h3 className="text-sm font-serif-brand font-semibold text-[#592B40]">
              Ventas por ciudad
            </h3>
            {report.byCity.length === 0 ? (
              <p className="text-xs text-[#7A4E63]">Sin datos en este período.</p>
            ) : (
              <div className="space-y-2 text-xs">
                {report.byCity.map((c) => (
                  <div key={c.city} className="flex items-center justify-between gap-2">
                    <span className="font-medium text-[#592B40]">{c.city}</span>
                    <span className="tabular-nums text-[#7A4E63]">
                      {c.orders} ped · <strong className="text-[#592B40]">{formatCOP(c.sales)}</strong>
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-[#FFFDFB] border border-[#DEC0CA]/55 rounded-2xl p-4 sm:p-5 space-y-2.5">
            <h3 className="text-sm font-serif-brand font-semibold text-[#592B40]">
              Ventas por origen (UTM y Landings)
            </h3>
            {report.bySource.length === 0 ? (
              <p className="text-xs text-[#7A4E63]">Sin datos en este período.</p>
            ) : (
              <div className="space-y-2 text-xs">
                {report.bySource.map((s) => (
                  <div key={s.source} className="flex items-center justify-between gap-2">
                    <span className="font-medium text-[#592B40] truncate">{s.source}</span>
                    <span className="tabular-nums text-[#7A4E63] shrink-0">
                      {s.orders} ped · <strong className="text-[#592B40]">{formatCOP(s.sales)}</strong>
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-[#FFFDFB] border border-[#DEC0CA]/55 rounded-2xl p-4 sm:p-5 space-y-2.5">
            <h3 className="text-sm font-serif-brand font-semibold text-[#592B40]">
              Pedidos por código (Club Dulzara / promos)
            </h3>
            {report.byCoupon.length === 0 ? (
              <p className="text-xs text-[#7A4E63]">Sin pedidos con código en este período.</p>
            ) : (
              <div className="space-y-2 text-xs">
                {report.byCoupon.map((cp) => (
                  <div key={cp.code} className="flex items-center justify-between gap-2">
                    <span className="font-mono font-semibold text-[#A84B68]">{cp.code}</span>
                    <span className="tabular-nums text-[#7A4E63]">
                      {cp.orders} usos{cp.discounts > 0 ? ` · Desc ${formatCOP(cp.discounts)}` : ''} ·{' '}
                      <strong className="text-[#592B40]">{formatCOP(cp.sales)}</strong>
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
