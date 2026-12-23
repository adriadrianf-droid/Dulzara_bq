import React, { useEffect, useMemo } from 'react';
import {
  ArrowRight,
  ChevronRight,
  MessageCircle,
  Sparkles,
  ShieldCheck,
  CalendarDays,
  CheckCircle2,
} from 'lucide-react';
import type { Brand, CategoryItem, Product, SelectedShade, StoreSettings } from '../types/store';
import {
  LOCAL_TRUST_STRIP_TEXT,
  RETURN_POLICY_SECTION,
  SEMANTIC_HUBS,
  SEMANTIC_HUB_LIST,
  selectProductsForSemanticHub,
  buildHubFaqs,
  buildHubAnswerFirstSummary,
  buildHubComparisonTable,
  buildClimateRoutineSuggestion,
  buildApiWhatsAppUrl,
  formatCatalogUpdatedDate,
  formatCopCompact,
  type SemanticHubSlug,
} from '../utils/seoAeoContent';
import { formatCOP } from '../utils/formatters';
import { getProductSlug } from '../utils/seo';
import {
  trackAeoHubProductClick,
  trackWhatsappAdviceClick,
} from '../utils/analyticsEvents';
import { ProductCard } from './ProductCard';
import {
  CatalogPaginationFooter,
  useProgressivePagination,
} from './CatalogPaginationFooter';
import { AeoFaqSection } from './AeoFaqSection';

interface SemanticHubViewProps {
  hubSlug: SemanticHubSlug;
  customerProducts: Product[];
  brands: Brand[];
  brandById: Map<string, Brand>;
  categories?: CategoryItem[];
  settings: StoreSettings;
  inCartProductIds: Set<string>;
  onAddToCart: (product: Product, selectedShade?: SelectedShade) => void;
  onQuickView: (product: Product) => void;
  onOpenProduct: (product: Product) => void;
  onNavigateHome: () => void;
  onNavigateCatalog: () => void;
  onNavigateCategories: () => void;
  onNavigateBrands: () => void;
  onNavigateHub: (slug: SemanticHubSlug) => void;
  onOpenWhatsAppAdvice: () => void;
}

export const SemanticHubView: React.FC<SemanticHubViewProps> = ({
  hubSlug,
  customerProducts,
  brands,
  brandById,
  settings,
  inCartProductIds,
  onAddToCart,
  onQuickView,
  onOpenProduct,
  onNavigateHome,
  onNavigateCatalog,
  onNavigateCategories,
  onNavigateBrands,
  onNavigateHub,
}) => {
  const hub = SEMANTIC_HUBS[hubSlug];

  // Scroll smoothly to hash anchor (e.g. #politica-de-cambios) when arriving on the hub
  useEffect(() => {
    if (typeof window === 'undefined' || !window.location.hash) return;
    const targetId = window.location.hash.replace(/^#/, '');
    if (!targetId) return;
    const timer = window.setTimeout(() => {
      const el = document.getElementById(targetId);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }, 120);
    return () => window.clearTimeout(timer);
  }, [hubSlug]);

  const matchedProducts = useMemo(
    () => selectProductsForSemanticHub(hubSlug, customerProducts, { limit: 24, minItems: 12 }),
    [hubSlug, customerProducts]
  );

  const pagination = useProgressivePagination(matchedProducts.length, `hub-${hubSlug}`);
  const visibleProducts = useMemo(
    () => matchedProducts.slice(0, pagination.visibleCount),
    [matchedProducts, pagination.visibleCount]
  );

  const answerFirstSummary = useMemo(
    () =>
      buildHubAnswerFirstSummary(hubSlug, {
        settings,
        matchedProducts,
        brands,
      }),
    [hubSlug, settings, matchedProducts, brands]
  );

  const comparisonTable = useMemo(
    () =>
      buildHubComparisonTable(hubSlug, {
        settings,
        matchedProducts,
      }),
    [hubSlug, settings, matchedProducts]
  );

  const climateRoutine = useMemo(
    () =>
      hubSlug === 'maquillaje-clima-calido'
        ? buildClimateRoutineSuggestion(customerProducts, settings)
        : null,
    [hubSlug, customerProducts, settings]
  );

  const hubFaqs = useMemo(
    () =>
      buildHubFaqs(hubSlug, {
        settings,
        matchedProducts,
        brands,
      }),
    [hubSlug, settings, matchedProducts, brands]
  );

  const siblingHubs = useMemo(
    () => SEMANTIC_HUB_LIST.filter((item) => item.slug !== hubSlug),
    [hubSlug]
  );

  const updatedDateLabel = useMemo(() => {
    let latestIso: string | undefined;
    for (const p of customerProducts) {
      if (p.updatedAt && (!latestIso || p.updatedAt > latestIso)) {
        latestIso = p.updatedAt;
      }
    }
    return formatCatalogUpdatedDate(latestIso);
  }, [customerProducts]);

  const whatsappAdviceHref = useMemo(
    () => buildApiWhatsAppUrl(settings.whatsappNumber, hub.whatsappAdvicePrompt),
    [settings.whatsappNumber, hub.whatsappAdvicePrompt]
  );

  const handleLinkClick = (
    e: React.MouseEvent<HTMLAnchorElement>,
    callback: () => void
  ) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    callback();
  };

  const handleHubProductOpen = (product: Product) => {
    trackAeoHubProductClick({
      hub_slug: hubSlug,
      item_category: product.category,
      cart_value_cop: product.price,
      source_location: 'semantic_hub_grid',
    });
    onOpenProduct(product);
  };

  return (
    <div className="pb-4">
      <section className="py-6 sm:py-10 max-w-7xl mx-auto px-3.5 sm:px-6 lg:px-8 space-y-6 sm:space-y-8">
        {/* Breadcrumb */}
        <nav
          aria-label="Ruta de navegación"
          className="flex items-center flex-wrap gap-1.5 text-xs text-[#7A4E63]"
        >
          <a
            href="/"
            onClick={(e) => handleLinkClick(e, onNavigateHome)}
            className="hover:text-[#A84B68] transition-colors"
          >
            Inicio
          </a>
          <ChevronRight className="w-3.5 h-3.5 text-[#DEC0CA]" aria-hidden="true" />
          <span className="text-[#592B40] font-medium" aria-current="page">
            {hub.navLabel}
          </span>
        </nav>

        {/* Editorial Hero Card */}
        <div className="rounded-3xl bg-gradient-to-br from-[#FFFDFB] via-[#FCF8FA] to-[#FBF5F7] border border-[#DEC0CA]/55 p-5 sm:p-8 lg:p-9 shadow-[0_6px_24px_-12px_rgba(168,75,104,0.16)] space-y-5">
          <div className="max-w-3xl space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#A84B68]">
                <span aria-hidden="true" className="w-4 h-[1.5px] bg-[#A84B68]/60 rounded-full" />
                <span>{hub.kicker}</span>
                <span aria-hidden="true" className="text-[10px] font-serif">✦</span>
              </div>
              <span className="inline-flex items-center gap-1.5 text-[11px] text-[#7A4E63]">
                <CalendarDays className="w-3.5 h-3.5 text-[#A84B68]" aria-hidden="true" />
                <span>Actualizado: {updatedDateLabel}</span>
              </span>
            </div>

            <h1 className="text-2xl sm:text-3xl lg:text-4xl font-serif-brand font-semibold text-[#592B40] leading-tight">
              {hub.h1}
            </h1>

            <p className="text-xs sm:text-sm text-[#7A4E63] leading-relaxed">
              {hub.intro}
            </p>

            {/* Quick Anchor Index ("En esta guía") */}
            <nav
              aria-label="En esta guía"
              className="flex flex-wrap items-center gap-1.5 pt-1 text-xs"
            >
              <span className="font-semibold text-[#592B40] mr-1">En esta guía:</span>
              {hub.quickIndex.map((anchor) => (
                <a
                  key={anchor.id}
                  href={`#${anchor.id}`}
                  className="px-3 py-1 rounded-full bg-[#FFFDFB] border border-[#DEC0CA]/60 hover:border-[#A84B68] text-[#592B40] hover:text-[#A84B68] font-medium transition-colors"
                >
                  {anchor.label}
                </a>
              ))}
            </nav>

            {/* Answer-First Summary Box */}
            <div
              id="resumen-rapido"
              className="rounded-2xl bg-[#FFFDFB] border border-[#DEC0CA]/65 p-4 sm:p-5 space-y-1.5 scroll-mt-24"
            >
              <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#A84B68]">
                Resumen rápido · Datos en vivo Dulzara
              </p>
              <p className="text-xs sm:text-sm text-[#592B40] leading-relaxed">
                {answerFirstSummary}
              </p>
            </div>

            {/* Local Trust Strip */}
            <div className="rounded-2xl bg-[#F7ECEF]/80 border border-[#DEC0CA]/55 px-4 py-2.5 flex items-center gap-2 text-[11px] sm:text-xs font-medium text-[#592B40]">
              <ShieldCheck className="w-4 h-4 text-[#A84B68] shrink-0" aria-hidden="true" />
              <span>{LOCAL_TRUST_STRIP_TEXT}</span>
            </div>

            {/* Conversion CTAs */}
            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <a
                href="/catalogo"
                onClick={(e) => handleLinkClick(e, onNavigateCatalog)}
                className="btn-dulzara-primary inline-flex items-center justify-center gap-1.5 min-h-[40px] px-5 py-2.5 rounded-full text-xs sm:text-sm font-semibold leading-none"
              >
                <span>Ver catálogo completo</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </a>
              <a
                href={whatsappAdviceHref}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() =>
                  trackWhatsappAdviceClick({
                    hub_slug: hubSlug,
                    source_location: 'semantic_hub_hero',
                  })
                }
                className="inline-flex items-center justify-center gap-2 min-h-[40px] px-4 py-2.5 rounded-full bg-[#E8F3EC] hover:bg-[#D8EBDF] text-[#215B44] border border-[#215B44]/20 text-xs sm:text-[13px] font-semibold leading-none transition-colors"
              >
                <MessageCircle className="w-4 h-4 shrink-0" />
                <span>¿Dudas con tu tono? Te asesoramos por WhatsApp ♡</span>
              </a>
            </div>
          </div>

          {/* 3 Editorial Tips */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 sm:gap-4 pt-2 border-t border-[#DEC0CA]/40">
            {hub.editorialTips.map((tip) => (
              <div
                key={tip.title}
                className="rounded-2xl bg-[#FFFDFB]/90 border border-[#DEC0CA]/45 p-4 space-y-1.5"
              >
                <h3 className="text-xs sm:text-[13px] font-semibold text-[#592B40] leading-snug">
                  {tip.title}
                </h3>
                <p className="text-[11px] sm:text-xs text-[#7A4E63] leading-relaxed">
                  {tip.detail}
                </p>
              </div>
            ))}
          </div>
        </div>

        {/* Hub 2 Special Section: Dynamic Warm-Climate Routine near Free-Shipping Threshold */}
        {hubSlug === 'maquillaje-clima-calido' && climateRoutine && climateRoutine.items.length > 0 && (
          <div
            id="rutina-caribe"
            className="rounded-3xl bg-[#FFFDFB] border border-[#DEC0CA]/55 p-5 sm:p-7 space-y-4 scroll-mt-24 shadow-[0_6px_22px_-14px_rgba(89,43,64,0.12)]"
          >
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
              <div>
                <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#A84B68]">
                  Rutina Sugerida en Vivo
                </span>
                <h2 className="text-lg sm:text-xl font-serif-brand font-semibold text-[#592B40] mt-0.5">
                  Rutina para clima cálido cerca de {formatCopCompact(climateRoutine.freeThresholdCop)} COP
                </h2>
              </div>
              <span className="text-xs font-semibold text-[#215B44] bg-[#E8F3EC] px-3 py-1 rounded-full w-fit tabular-nums">
                Total rutina: {formatCOP(climateRoutine.totalCop)}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {climateRoutine.items.map(({ step, product }) => (
                <a
                  key={product.id}
                  href={`/productos/${getProductSlug(product)}`}
                  onClick={(e) => handleLinkClick(e, () => handleHubProductOpen(product))}
                  className="rounded-2xl bg-[#FCF8FA] border border-[#DEC0CA]/50 hover:border-[#A84B68] p-3.5 flex flex-col justify-between gap-2 transition-colors"
                >
                  <div className="space-y-1">
                    <span className="text-[10.5px] font-semibold uppercase tracking-wide text-[#A84B68] block">
                      {step}
                    </span>
                    <p className="text-xs font-semibold text-[#592B40] line-clamp-2">
                      {product.name}
                    </p>
                  </div>
                  <div className="flex items-center justify-between text-xs pt-1 border-t border-[#DEC0CA]/35">
                    <span className="font-bold text-[#592B40] tabular-nums">
                      {formatCOP(product.price)}
                    </span>
                    <span className="text-[11px] font-semibold text-[#A84B68]">Ver →</span>
                  </div>
                </a>
              ))}
            </div>
          </div>
        )}

        {/* Hub 4 Special Section: Transparent Return Policy (Ley 1480 Art. 47 num. 7) */}
        {hubSlug === 'maquillaje-original-invima-colombia' && (
          <section
            id={RETURN_POLICY_SECTION.id}
            className="rounded-3xl bg-[#FFFDFB] border border-[#DEC0CA]/60 p-5 sm:p-7 space-y-4 scroll-mt-24 shadow-[0_6px_22px_-14px_rgba(89,43,64,0.12)]"
          >
            <div className="space-y-1.5">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-[#A84B68]">
                <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Ley 1480 de 2011 · Art. 47 numeral 7</span>
              </span>
              <h2 className="text-xl sm:text-2xl font-serif-brand font-semibold text-[#592B40]">
                {RETURN_POLICY_SECTION.title}
              </h2>
              <p className="text-xs sm:text-sm text-[#592B40] leading-relaxed">
                {RETURN_POLICY_SECTION.summary}
              </p>
            </div>

            <ul className="space-y-2.5 text-xs sm:text-[13px] text-[#7A4E63]">
              {RETURN_POLICY_SECTION.points.map((point) => (
                <li key={point} className="flex items-start gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-[#A84B68] shrink-0 mt-0.5" aria-hidden="true" />
                  <span className="leading-relaxed">{point}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* Live Curated Product Selection */}
        <div id="productos-disponibles" className="space-y-4 scroll-mt-24">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
            <div>
              <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#A84B68]">
                Selección Disponible Hoy
              </span>
              <h2 className="text-xl sm:text-2xl font-serif-brand font-semibold text-[#592B40] leading-tight mt-0.5">
                Productos recomendados ({matchedProducts.length})
              </h2>
            </div>
            <p className="text-xs text-[#7A4E63]">
              Precios en pesos colombianos (COP) · Stock en vivo
            </p>
          </div>

          {matchedProducts.length === 0 ? (
            <div className="py-12 px-6 text-center bg-[#FFFDFB] rounded-3xl border border-[#DEC0CA]/55 space-y-3">
              <div className="w-12 h-12 rounded-full bg-[#F7ECEF] flex items-center justify-center mx-auto text-[#A84B68]">
                <Sparkles className="w-5 h-5" />
              </div>
              <p className="text-xs sm:text-sm text-[#7A4E63] max-w-md mx-auto">
                {hub.emptyFallbackNote}
              </p>
              <a
                href="/catalogo"
                onClick={(e) => handleLinkClick(e, onNavigateCatalog)}
                className="btn-dulzara-primary inline-flex items-center justify-center min-h-[38px] px-5 py-2.5 rounded-full text-xs font-semibold leading-none"
              >
                Explorar catálogo completo
              </a>
            </div>
          ) : (
            <div className="pb-2">
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-3.5 md:gap-4">
                {visibleProducts.map((product, index) => {
                  const linkedBrand =
                    product.isRecognizedBrand && product.brandId
                      ? brandById.get(product.brandId)
                      : undefined;
                  const isNewlyRevealed =
                    pagination.revealedBatchStart >= 0 &&
                    index >= pagination.revealedBatchStart;
                  const staggerDelayMs = isNewlyRevealed
                    ? Math.min((index - pagination.revealedBatchStart) * 32, 320)
                    : 0;
                  return (
                    <div
                      key={product.id}
                      className={isNewlyRevealed ? 'h-full animate-dulzara-batch-reveal' : 'h-full'}
                      style={
                        isNewlyRevealed
                          ? { animationDelay: `${staggerDelayMs}ms` }
                          : undefined
                      }
                    >
                      <ProductCard
                        product={product}
                        brandName={linkedBrand?.name}
                        onAddToCart={onAddToCart}
                        onQuickView={onQuickView}
                        onOpenProduct={handleHubProductOpen}
                        isItemInCart={inCartProductIds.has(product.id)}
                      />
                    </div>
                  );
                })}
              </div>

              <CatalogPaginationFooter
                visibleCount={visibleProducts.length}
                totalCount={matchedProducts.length}
                pageStep={pagination.pageStep}
                remainingCount={pagination.remainingCount}
                nextBatchSize={pagination.nextBatchSize}
                progressPercent={pagination.progressPercent}
                onLoadMore={pagination.loadMore}
                scrollTopElementId="productos-disponibles"
                scrollTopLabel={`Volver al inicio de ${hub.navLabel}`}
              />
            </div>
          )}
        </div>

        {/* Related Semantic Hubs & Core Store Directories */}
        <div className="rounded-3xl bg-[#FBF5F7] border border-[#DEC0CA]/50 p-5 sm:p-6 space-y-3.5">
          <h2 className="text-sm sm:text-base font-serif-brand font-semibold text-[#592B40]">
            Sigue explorando Dulzara
          </h2>
          <div className="flex flex-wrap gap-2.5">
            {siblingHubs.map((other) => (
              <a
                key={other.slug}
                href={other.path}
                onClick={(e) => handleLinkClick(e, () => onNavigateHub(other.slug))}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#FFFDFB] border border-[#DEC0CA]/60 hover:border-[#A84B68] text-xs font-semibold text-[#592B40] hover:text-[#A84B68] transition-colors"
              >
                <span>{other.navLabel}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </a>
            ))}
            <a
              href="/categorias"
              onClick={(e) => handleLinkClick(e, onNavigateCategories)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#FFFDFB] border border-[#DEC0CA]/60 hover:border-[#A84B68] text-xs font-medium text-[#7A4E63] hover:text-[#A84B68] transition-colors"
            >
              <span>Todas las categorías</span>
            </a>
            <a
              href="/marcas"
              onClick={(e) => handleLinkClick(e, onNavigateBrands)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#FFFDFB] border border-[#DEC0CA]/60 hover:border-[#A84B68] text-xs font-medium text-[#7A4E63] hover:text-[#A84B68] transition-colors"
            >
              <span>Directorio de marcas</span>
            </a>
          </div>
        </div>
      </section>

      {/* Comparison Table + Visible H2 AEO Questions */}
      <AeoFaqSection
        id="preguntas-clave"
        title={`Preguntas clave sobre ${hub.navLabel.toLowerCase()}`}
        subtitle="Información verificada sobre cobertura en Barranquilla y Soledad, stock real y precios en COP."
        comparisonTable={comparisonTable}
        faqs={hubFaqs}
      />
    </div>
  );
};
