import React, { useEffect, useMemo, useState } from 'react';
import {
  Sparkles,
  Tag,
  Truck,
  ShieldCheck,
  ArrowRight,
  ShoppingBag,
  Loader2,
  AlertCircle,
  MessageCircle,
} from 'lucide-react';
import firebaseConfig from '../../firebase-applet-config.json';
import { computeOrderPricing } from '../../api/_lib/pricing';
import type {
  Product,
  PromoLanding,
  SelectedShade,
  StoreSettings,
} from '../types/store';
import { createWhatsAppUrl, formatCOP, getVariantLabel } from '../utils/formatters';
import { CLUB_DULZARA_URL } from '../utils/seoAeoContent';
import { isCatalogProductAvailable, isCatalogShadeAvailable } from '../utils/availability';
import { recordLandingAttribution } from '../utils/attribution';
import { BeautyImage } from './BeautyImage';
import { SwatchCircle } from './SwatchCircle';

interface FsVal {
  stringValue?: string;
  integerValue?: string;
  doubleValue?: number;
  booleanValue?: boolean;
  nullValue?: null;
  arrayValue?: { values?: FsVal[] };
  mapValue?: { fields?: Record<string, FsVal> };
}

function decodeFsVal(v?: FsVal): unknown {
  if (!v) return undefined;
  if ('stringValue' in v && v.stringValue !== undefined) return v.stringValue;
  if ('booleanValue' in v && v.booleanValue !== undefined) return v.booleanValue;
  if ('integerValue' in v && v.integerValue !== undefined) return Number(v.integerValue);
  if ('doubleValue' in v && v.doubleValue !== undefined) return v.doubleValue;
  if ('nullValue' in v) return null;
  if (v.arrayValue) return (v.arrayValue.values || []).map((item) => decodeFsVal(item));
  if (v.mapValue) {
    const out: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(v.mapValue.fields || {})) {
      out[k] = decodeFsVal(val);
    }
    return out;
  }
  return undefined;
}

export interface LandingOneTapPayload {
  items: Array<{ product: Product; quantity: number; selectedShade?: SelectedShade }>;
  couponCode?: string;
  landingSlug: string;
}

interface LandingPageViewProps {
  slug: string;
  products: Product[];
  settings: StoreSettings;
  onOneTapOrder: (payload: LandingOneTapPayload) => Promise<void> | void;
  onNavigateCatalog: () => void;
}

export const LandingPageView: React.FC<LandingPageViewProps> = ({
  slug,
  products,
  settings,
  onOneTapOrder,
  onNavigateCatalog,
}) => {
  const [landing, setLanding] = useState<PromoLanding | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'unavailable'>('loading');
  const [selectedShades, setSelectedShades] = useState<Record<string, SelectedShade>>({});
  const [isOrdering, setIsOrdering] = useState(false);

  // Ensure client-side noindex while viewing /promo/:slug and record landing attribution
  useEffect(() => {
    recordLandingAttribution(slug);
    if (typeof document === 'undefined') return;
    const robotsMeta = document.querySelector('meta[name="robots"]');
    const prevContent = robotsMeta?.getAttribute('content') || '';
    if (robotsMeta) {
      robotsMeta.setAttribute('content', 'noindex, nofollow');
    } else {
      const m = document.createElement('meta');
      m.name = 'robots';
      m.content = 'noindex, nofollow';
      document.head.appendChild(m);
    }
    return () => {
      const meta = document.querySelector('meta[name="robots"]');
      if (meta && prevContent) {
        meta.setAttribute('content', prevContent);
      }
    };
  }, [slug]);

  // Fetch landing via plain Firestore REST GET — ZERO Firebase SDK bytes loaded
  useEffect(() => {
    let cancelled = false;
    setStatus('loading');
    setLanding(null);

    const safeSlug = String(slug || '').trim().toLowerCase();
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(safeSlug)) {
      setStatus('unavailable');
      return;
    }

    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      firebaseConfig.projectId
    )}/databases/${encodeURIComponent(
      firebaseConfig.firestoreDatabaseId
    )}/documents/landings/${encodeURIComponent(safeSlug)}?key=${encodeURIComponent(
      firebaseConfig.apiKey
    )}`;

    fetch(url, { headers: { Accept: 'application/json' } })
      .then(async (res) => {
        if (!res.ok) return null;
        const doc = (await res.json()) as { fields?: Record<string, FsVal> };
        if (!doc?.fields) return null;
        const decoded: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(doc.fields)) {
          decoded[k] = decodeFsVal(v);
        }
        const active = decoded.active === true;
        const now = Date.now();
        const startsAt = typeof decoded.startsAt === 'string' ? decoded.startsAt : undefined;
        const expiresAt = typeof decoded.expiresAt === 'string' ? decoded.expiresAt : undefined;
        if (!active) return null;
        if (startsAt && Number.isFinite(Date.parse(startsAt)) && now < Date.parse(startsAt)) {
          return null;
        }
        if (expiresAt && Number.isFinite(Date.parse(expiresAt)) && now > Date.parse(expiresAt)) {
          return null;
        }
        const productIds = Array.isArray(decoded.productIds)
          ? decoded.productIds.map((id) => String(id)).filter(Boolean)
          : [];
        if (productIds.length === 0) return null;

        return {
          slug: String(decoded.slug || safeSlug),
          title: String(decoded.title || 'Promo Dulzara'),
          ...(typeof decoded.subtitle === 'string' && decoded.subtitle
            ? { subtitle: decoded.subtitle }
            : {}),
          heroImageUrl: String(decoded.heroImageUrl || ''),
          productIds,
          ...(typeof decoded.couponCode === 'string' && decoded.couponCode
            ? { couponCode: decoded.couponCode.toUpperCase() }
            : {}),
          ctaText: String(decoded.ctaText || 'Agregar todo y pedir'),
          ...(typeof decoded.badgeText === 'string' && decoded.badgeText
            ? { badgeText: decoded.badgeText }
            : {}),
          active: true,
          ...(startsAt ? { startsAt } : {}),
          ...(expiresAt ? { expiresAt } : {}),
          createdAt: String(decoded.createdAt || ''),
          updatedAt: String(decoded.updatedAt || ''),
        } satisfies PromoLanding;
      })
      .then((parsed) => {
        if (cancelled) return;
        if (parsed) {
          setLanding(parsed);
          setStatus('ready');
          if (typeof document !== 'undefined') {
            document.title = `${parsed.title} | Dulzara`;
          }
        } else {
          setStatus('unavailable');
        }
      })
      .catch(() => {
        if (!cancelled) setStatus('unavailable');
      });

    return () => {
      cancelled = true;
    };
  }, [slug]);

  const comboProducts = useMemo(() => {
    if (!landing) return [];
    const byId = new Map(products.map((p) => [p.id, p]));
    const resolved: Product[] = [];
    for (const id of landing.productIds) {
      const prod = byId.get(id);
      if (prod && isCatalogProductAvailable(prod)) {
        resolved.push(prod);
      }
    }
    return resolved;
  }, [landing, products]);

  // Auto-select first available shade for products that have shades
  useEffect(() => {
    if (comboProducts.length === 0) return;
    setSelectedShades((prev) => {
      const next = { ...prev };
      let changed = false;
      for (const prod of comboProducts) {
        if (prod.shades && prod.shades.length > 0 && !next[prod.id]) {
          const firstAvail =
            prod.shades.find((s) => isCatalogShadeAvailable(prod, s)) || prod.shades[0];
          if (firstAvail) {
            next[prod.id] = {
              id: firstAvail.id,
              name: firstAvail.name,
              colorHex: firstAvail.colorHex,
              finish: firstAvail.finish,
            };
            changed = true;
          }
        }
      }
      return changed ? next : prev;
    });
  }, [comboProducts]);

  const comboSubtotal = useMemo(
    () => comboProducts.reduce((sum, p) => sum + p.price, 0),
    [comboProducts]
  );

  const originalSubtotal = useMemo(
    () =>
      comboProducts.reduce(
        (sum, p) => sum + (p.originalPrice && p.originalPrice > p.price ? p.originalPrice : p.price),
        0
      ),
    [comboProducts]
  );

  const catalogSavings = Math.max(0, originalSubtotal - comboSubtotal);

  const pricing = useMemo(
    () =>
      computeOrderPricing({
        subtotal: comboSubtotal,
        city: 'Barranquilla',
        settings,
        coupon: null,
      }),
    [comboSubtotal, settings]
  );

  const estimatedDulzipuntos = Math.floor(pricing.merchandiseNet / 1000);

  const handleOneTapClick = async () => {
    if (!landing || comboProducts.length === 0 || isOrdering) return;
    setIsOrdering(true);
    try {
      const items = comboProducts.map((product) => ({
        product,
        quantity: 1,
        ...(selectedShades[product.id] ? { selectedShade: selectedShades[product.id] } : {}),
      }));
      await onOneTapOrder({
        items,
        couponCode: landing.couponCode,
        landingSlug: landing.slug,
      });
    } finally {
      setIsOrdering(false);
    }
  };

  if (status === 'loading') {
    return (
      <section className="max-w-2xl mx-auto px-4 py-16 text-center space-y-3">
        <Loader2 className="w-7 h-7 animate-spin text-[#A84B68] mx-auto" />
        <p className="text-xs text-[#7A4E63]">Cargando oferta especial de Dulzara...</p>
      </section>
    );
  }

  if (status === 'unavailable' || !landing || comboProducts.length === 0) {
    return (
      <section className="max-w-xl mx-auto px-4 py-14 text-center">
        <div className="bg-[#FFFDFB] border border-[#DEC0CA]/55 rounded-3xl p-7 sm:p-9 shadow-sm space-y-4">
          <div className="w-14 h-14 rounded-full bg-[#F7ECEF] text-[#A84B68] flex items-center justify-center mx-auto">
            <AlertCircle className="w-7 h-7" />
          </div>
          <h1 className="text-xl sm:text-2xl font-serif-brand font-semibold text-[#592B40]">
            Esta promoción ya finalizó o no está disponible
          </h1>
          <p className="text-xs sm:text-sm text-[#7A4E63] leading-relaxed">
            Pero tenemos todo nuestro catálogo de maquillaje original y skincare listo para entrega rápida en Barranquilla y Soledad.
          </p>
          <button
            type="button"
            onClick={onNavigateCatalog}
            className="btn-dulzara-primary inline-flex items-center justify-center gap-2 px-6 py-3 rounded-full text-sm font-semibold cursor-pointer"
          >
            <span>Explorar catálogo completo</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </section>
    );
  }

  return (
    <article className="max-w-2xl mx-auto px-4 pt-4 pb-28 sm:pb-12 space-y-5">
      {/* Hero Card */}
      <div className="bg-[#FFFDFB] border border-[#DEC0CA]/55 rounded-3xl overflow-hidden shadow-sm">
        <div className="relative aspect-[16/10] sm:aspect-[16/9] bg-[#FBF5F7] overflow-hidden">
          <img
            src={landing.heroImageUrl}
            alt={landing.title}
            loading="eager"
            fetchPriority="high"
            decoding="async"
            className="w-full h-full object-cover"
          />
          {landing.badgeText && (
            <span className="absolute top-3 left-3 inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#592B40]/90 text-white text-[11px] font-semibold backdrop-blur-xs shadow-sm">
              <Sparkles className="w-3.5 h-3.5 text-[#E6C1CC]" />
              <span>{landing.badgeText}</span>
            </span>
          )}
        </div>

        <div className="p-5 sm:p-6 space-y-2.5 text-center">
          <h1 className="text-2xl sm:text-3xl font-serif-brand font-semibold text-[#592B40] leading-tight">
            {landing.title}
          </h1>
          {landing.subtitle && (
            <p className="text-xs sm:text-sm text-[#7A4E63] max-w-lg mx-auto leading-relaxed">
              {landing.subtitle}
            </p>
          )}
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1 text-[11px] font-semibold">
            {landing.couponCode && (
              <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-[#E8F3EC] text-[#215B44] border border-[#215B44]/25">
                <Tag className="w-3.5 h-3.5" />
                <span>Código {landing.couponCode} incluido</span>
              </span>
            )}
            <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-[#F7ECEF] text-[#592B40] border border-[#DEC0CA]/55">
              <ShieldCheck className="w-3.5 h-3.5 text-[#A84B68]" />
              <span>100% Original · Pago por transferencia, confirmado por WhatsApp</span>
            </span>
          </div>
        </div>
      </div>

      {/* Included Combo Items */}
      <div className="space-y-3">
        <div className="flex items-center justify-between px-1">
          <h2 className="text-sm font-serif-brand font-semibold text-[#592B40]">
            Qué incluye tu combo ({comboProducts.length}{' '}
            {comboProducts.length === 1 ? 'producto' : 'productos'})
          </h2>
          {catalogSavings > 0 && (
            <span className="text-[11px] font-semibold text-[#215B44] bg-[#E8F3EC] px-2.5 py-0.5 rounded-full">
              Ahorras {formatCOP(catalogSavings)}
            </span>
          )}
        </div>

        {landing.productIds.length > comboProducts.length && (
          <div className="px-3.5 py-2.5 rounded-2xl bg-amber-50 border border-amber-200/80 text-[11.5px] text-amber-900 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <span>
              Algunos artículos de esta oferta están temporalmente agotados; el total refleja únicamente los disponibles ahora.
            </span>
          </div>
        )}

        <div className="space-y-2.5">
          {comboProducts.map((product) => {
            const shades = (product.shades || []).filter((s) =>
              isCatalogShadeAvailable(product, s)
            );
            const chosenShade = selectedShades[product.id];
            const matchedShadeObj = chosenShade
              ? (product.shades || []).find((s) => s.id === chosenShade.id)
              : undefined;
            const thumbSrc = matchedShadeObj?.imageUrl?.trim()
              ? matchedShadeObj.imageUrl
              : product.imageUrl;
            return (
              <div
                key={product.id}
                className="bg-[#FFFDFB] border border-[#DEC0CA]/55 rounded-2xl p-3.5 flex gap-3.5 items-start shadow-2xs"
              >
                <div className="w-20 h-20 rounded-xl overflow-hidden bg-[#FBF5F7] border border-[#DEC0CA]/35 shrink-0">
                  <BeautyImage
                    src={thumbSrc}
                    alt={product.name}
                    category={product.category}
                    sizePreset="thumb"
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="flex-1 min-w-0 space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-xs sm:text-sm font-semibold text-[#592B40] leading-snug">
                      {product.name}
                    </h3>
                    <div className="text-right shrink-0 tabular-nums">
                      <span className="text-sm font-bold text-[#A84B68] block">
                        {formatCOP(product.price)}
                      </span>
                      {product.originalPrice && product.originalPrice > product.price && (
                        <span className="text-[11px] text-[#7A4E63] line-through block">
                          {formatCOP(product.originalPrice)}
                        </span>
                      )}
                    </div>
                  </div>
                  {product.shortDescription && (
                    <p className="text-[11px] text-[#7A4E63] line-clamp-2">
                      {product.shortDescription}
                    </p>
                  )}

                  {/* Inline shade selector ONLY when product requires variant selection */}
                  {shades.length > 0 && (
                    <div className="pt-1 space-y-1">
                      <span className="text-[10.5px] font-semibold text-[#592B40] block">
                        Elige tu {getVariantLabel(product.variantType).toLowerCase()}:{' '}
                        <strong className="text-[#A84B68]">{chosenShade?.name}</strong>
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {shades.map((shade) => {
                          const isSelected = chosenShade?.id === shade.id;
                          return (
                            <button
                              key={shade.id}
                              type="button"
                              onClick={() =>
                                setSelectedShades((prev) => ({
                                  ...prev,
                                  [product.id]: {
                                    id: shade.id,
                                    name: shade.name,
                                    colorHex: shade.colorHex,
                                    finish: shade.finish,
                                  },
                                }))
                              }
                              className={`inline-flex items-center gap-1 px-2 py-1 rounded-full text-[10.5px] border transition-colors cursor-pointer ${
                                isSelected
                                  ? 'bg-[#F7ECEF] border-[#A84B68] text-[#592B40] font-semibold'
                                  : 'bg-[#FFFDFB] border-[#DEC0CA]/60 text-[#7A4E63]'
                              }`}
                            >
                              <SwatchCircle
                                colorHex={shade.colorHex}
                                finish={shade.finish}
                                name={shade.name}
                                size="xs"
                              />
                              <span>{shade.name}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Combo Summary Card */}
      <div className="bg-[#FBF5F7] border border-[#DEC0CA]/55 rounded-2xl p-4 space-y-2 text-xs">
        <div className="flex justify-between text-[#7A4E63]">
          <span>Total del combo</span>
          <span className="font-semibold text-[#592B40] tabular-nums">
            {formatCOP(comboSubtotal)}
          </span>
        </div>
        {landing.couponCode && (
          <div className="flex items-start gap-1.5 text-[11px] text-[#215B44]">
            <Tag className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>
              El código <strong className="font-mono">{landing.couponCode}</strong> se adjuntará automáticamente a tu pedido de WhatsApp para validarlo al confirmar.
            </span>
          </div>
        )}
        <div className="flex items-center gap-1.5 text-[11px] text-[#592B40] pt-1 border-t border-[#DEC0CA]/40">
          <Truck className="w-3.5 h-3.5 text-[#A84B68] shrink-0" />
          {pricing.qualifiesFreeShipping ? (
            <span className="text-[#215B44] font-semibold">
              ¡Este combo califica para envío gratis en Barranquilla y Soledad! ✨
            </span>
          ) : (
            <span>
              Te faltan{' '}
              <strong className="text-[#A84B68] tabular-nums">
                {formatCOP(pricing.freeShippingRemaining)}
              </strong>{' '}
              para envío gratis en Barranquilla y Soledad.
            </span>
          )}
        </div>
        {estimatedDulzipuntos > 0 && (
          <div className="flex items-center gap-1.5 text-[11px] text-[#592B40] pt-1 border-t border-[#DEC0CA]/40">
            <Sparkles className="w-3.5 h-3.5 text-[#A84B68] shrink-0" aria-hidden="true" />
            <span>
              Sumarías aprox.{' '}
              <strong className="text-[#A84B68] tabular-nums">{estimatedDulzipuntos} Dulzipuntos</strong>{' '}
              en{' '}
              <a
                href={CLUB_DULZARA_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-[#A84B68] underline underline-offset-2 hover:text-[#8F3B56]"
              >
                Club Dulzara ♡
              </a>
            </span>
          </div>
        )}
      </div>

      {/* Subtle WhatsApp question link */}
      <div className="text-center">
        <a
          href={createWhatsAppUrl(
            settings.whatsappNumber,
            `¡Hola, Dulzara! Tengo una duda sobre la oferta "${landing.title}".`
          )}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#215B44] hover:underline"
        >
          <MessageCircle className="w-3.5 h-3.5" />
          <span>¿Dudas sobre esta oferta? Escríbenos por WhatsApp</span>
        </a>
      </div>

      {/* Desktop CTA + Mobile Sticky Bottom CTA */}
      <div className="fixed bottom-0 inset-x-0 z-40 sm:static bg-[#FFFDFB]/95 sm:bg-transparent backdrop-blur-md sm:backdrop-blur-none border-t border-[#DEC0CA]/60 sm:border-0 px-4 py-3 sm:p-0 shadow-2xl sm:shadow-none">
        <div className="max-w-2xl mx-auto flex items-center gap-3">
          <div className="sm:hidden shrink-0">
            <span className="text-[10px] uppercase tracking-wider text-[#7A4E63] block leading-none">
              Total combo
            </span>
            <span className="text-base font-bold text-[#592B40] tabular-nums">
              {formatCOP(pricing.merchandiseNet)}
            </span>
          </div>
          <button
            type="button"
            disabled={isOrdering}
            onClick={() => void handleOneTapClick()}
            data-testid="landing-one-tap-cta"
            className="btn-dulzara-primary flex-1 py-3.5 px-5 rounded-full text-sm font-semibold shadow-md hover:shadow-lg flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
          >
            {isOrdering ? (
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
            ) : (
              <ShoppingBag className="w-4 h-4 shrink-0" />
            )}
            <span className="leading-none">{landing.ctaText || 'Agregar todo y pedir'}</span>
            <ArrowRight className="w-4 h-4 shrink-0" />
          </button>
        </div>
      </div>
    </article>
  );
};
