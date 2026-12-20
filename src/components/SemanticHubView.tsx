import React, { useMemo } from 'react';
import { ArrowRight, ChevronRight, MessageCircle, Sparkles } from 'lucide-react';
import type { Brand, CategoryItem, Product, SelectedShade, StoreSettings } from '../types/store';
import {
  SEMANTIC_HUBS,
  SEMANTIC_HUB_LIST,
  selectProductsForSemanticHub,
  buildHubFaqs,
  type SemanticHubSlug,
} from '../utils/seoAeoContent';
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
  onOpenWhatsAppAdvice,
}) => {
  const hub = SEMANTIC_HUBS[hubSlug];

  const matchedProducts = useMemo(
    () => selectProductsForSemanticHub(hubSlug, customerProducts, { limit: 24, minItems: 12 }),
    [hubSlug, customerProducts]
  );

  const pagination = useProgressivePagination(matchedProducts.length, `hub-${hubSlug}`);
  const visibleProducts = useMemo(
    () => matchedProducts.slice(0, pagination.visibleCount),
    [matchedProducts, pagination.visibleCount]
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

  const handleLinkClick = (
    e: React.MouseEvent<HTMLAnchorElement>,
    callback: () => void
  ) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    callback();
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
            <div className="inline-flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#A84B68]">
              <span aria-hidden="true" className="w-4 h-[1.5px] bg-[#A84B68]/60 rounded-full" />
              <span>{hub.kicker}</span>
              <span aria-hidden="true" className="text-[10px] font-serif">✦</span>
            </div>

            <h1 className="text-2xl sm:text-3xl lg:text-4xl font-serif-brand font-semibold text-[#592B40] leading-tight">
              {hub.h1}
            </h1>

            <p className="text-xs sm:text-sm text-[#7A4E63] leading-relaxed">
              {hub.intro}
            </p>

            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={onOpenWhatsAppAdvice}
                className="btn-dulzara-primary inline-flex items-center justify-center gap-2 min-h-[40px] px-5 py-2.5 rounded-full text-xs sm:text-sm font-semibold leading-none cursor-pointer"
              >
                <MessageCircle className="w-4 h-4 shrink-0" />
                <span>Asesoría de tonos por WhatsApp</span>
              </button>
              <a
                href="/catalogo"
                onClick={(e) => handleLinkClick(e, onNavigateCatalog)}
                className="btn-dulzara-secondary inline-flex items-center justify-center gap-1.5 min-h-[40px] px-4 py-2.5 rounded-full text-xs sm:text-sm font-semibold leading-none"
              >
                <span>Ver catálogo completo</span>
                <ArrowRight className="w-3.5 h-3.5" />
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
                <h2 className="text-xs sm:text-[13px] font-semibold text-[#592B40] leading-snug">
                  {tip.title}
                </h2>
                <p className="text-[11px] sm:text-xs text-[#7A4E63] leading-relaxed">
                  {tip.detail}
                </p>
              </div>
            ))}
          </div>
        </div>

        {/* Live Curated Product Selection */}
        <div id="grid-hub-productos" className="space-y-4 scroll-mt-24">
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
                        onOpenProduct={onOpenProduct}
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
                scrollTopElementId="grid-hub-productos"
                scrollTopLabel={`Volver al inicio de ${hub.navLabel}`}
              />
            </div>
          )}
        </div>

        {/* Related Semantic Hubs & Core Store Directories */}
        <div className="rounded-3xl bg-[#FBF5F7] border border-[#DEC0CA]/50 p-5 sm:p-6 space-y-3.5">
          <h2 className="text-sm sm:text-base font-serif-brand font-semibold text-[#592B40]">
            Sigue explorando Dulzara Store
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

      {/* Answer-First AEO FAQs synced 100% with FAQPage JSON-LD */}
      <AeoFaqSection
        title={`Preguntas frecuentes sobre ${hub.navLabel.toLowerCase()}`}
        subtitle="Información verificada sobre cobertura en Barranquilla y Soledad, stock real y precios en COP."
        faqs={hubFaqs}
      />
    </div>
  );
};
