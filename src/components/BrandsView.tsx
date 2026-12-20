import React, { useState, useMemo } from 'react';
import { ArrowRight, Search, Sparkles, ChevronRight } from 'lucide-react';
import { Brand, Product } from '../types/store';
import { matchesSearchQuery } from '../utils/formatters';
import { BrandLogoCard } from './BrandLogoCard';
import {
  CatalogPaginationFooter,
  useProgressivePagination,
} from './CatalogPaginationFooter';

interface BrandsViewProps {
  brands: Brand[];
  customerProducts: Product[];
  hasLoadedBrands: boolean;
  onSelectBrand: (brand: Brand) => void;
  onNavigateHome: () => void;
}

export const BrandsView: React.FC<BrandsViewProps> = ({
  brands,
  hasLoadedBrands,
  onSelectBrand,
  onNavigateHome,
}) => {
  const [brandFilter, setBrandFilter] = useState('');

  const filteredBrands = useMemo(() => {
    const q = brandFilter.trim();
    if (!q) return brands;
    return brands.filter(
      (b) =>
        matchesSearchQuery(b.name, q) ||
        matchesSearchQuery(b.description || '', q)
    );
  }, [brands, brandFilter]);

  const brandsPagination = useProgressivePagination(
    filteredBrands.length,
    `brands|${brandFilter.trim().toLowerCase()}`
  );
  const visibleBrands = useMemo(
    () => filteredBrands.slice(0, brandsPagination.visibleCount),
    [filteredBrands, brandsPagination.visibleCount]
  );

  const handleLinkClick = (
    e: React.MouseEvent<HTMLAnchorElement>,
    callback: () => void
  ) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
      return;
    }
    e.preventDefault();
    callback();
  };

  return (
    <section
      id="directorio-marcas"
      className="py-6 sm:py-10 lg:py-12 max-w-7xl mx-auto px-3.5 sm:px-6 lg:px-8 space-y-6 sm:space-y-8 scroll-mt-20"
    >
      {/* Editorial Breadcrumb */}
      <nav
        aria-label="Ruta de navegación"
        className="flex items-center gap-1.5 text-xs text-[#7A4E63]"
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
          Marcas
        </span>
      </nav>

      {/* Editorial Header — unified with Home Brands Showcase */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-5 border-b border-[#DEC0CA]/45">
        <div className="space-y-1.5 max-w-2xl">
          <div className="inline-flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#A84B68]">
            <span aria-hidden="true" className="w-4 h-[1.5px] bg-[#A84B68]/55 rounded-full" />
            <span>Descubre tus favoritas</span>
            <span aria-hidden="true" className="text-[10px] font-serif">✦</span>
          </div>
          <h1 className="text-2xl sm:text-3xl lg:text-4xl font-serif-brand font-semibold text-[#592B40] leading-tight tracking-tight text-balance">
            Belleza de las marcas que amas
          </h1>
          <p className="text-xs sm:text-sm text-[#7A4E63] leading-relaxed">
            Selecciona tu marca favorita para explorar todos sus productos originales en Dulzara.
          </p>
        </div>

        {/* Local Brand Search when there are multiple brands */}
        {brands.length >= 4 && (
          <div className="relative w-full md:w-68 shrink-0">
            <Search className="w-4 h-4 text-[#A84B68] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={brandFilter}
              onChange={(e) => setBrandFilter(e.target.value)}
              placeholder="Buscar marca..."
              aria-label="Buscar marca"
              className="w-full pl-10 pr-4 py-2.5 text-xs sm:text-sm bg-[#FFFDFB] border border-[#DEC0CA]/60 focus:border-[#A84B68] rounded-full focus:outline-none text-[#592B40] placeholder-[#7A4E63]/70 transition-all"
            />
          </div>
        )}
      </div>

      {/* Content Area */}
      {!hasLoadedBrands && brands.length === 0 ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3 sm:gap-4 lg:gap-5">
          {[1, 2, 3, 4, 5].map((skeleton) => (
            <div
              key={skeleton}
              className="rounded-2xl sm:rounded-3xl bg-[#FFFDFB] border border-[#DEC0CA]/45 overflow-hidden animate-pulse"
            >
              <div className="aspect-[16/10] bg-[#FFFFFF]" />
              <div className="border-t border-[#DEC0CA]/30 py-3.5 px-4">
                <div className="h-4 w-2/3 mx-auto rounded-full bg-[#F7ECEF]" />
              </div>
            </div>
          ))}
        </div>
      ) : brands.length === 0 ? (
        <div className="py-14 px-6 text-center bg-[#FFFDFB] rounded-3xl border border-[#DEC0CA]/55 shadow-2xs space-y-4">
          <div className="w-14 h-14 rounded-full bg-[#F7ECEF] flex items-center justify-center mx-auto text-[#A84B68]">
            <Sparkles className="w-6 h-6" />
          </div>
          <div className="max-w-md mx-auto space-y-1.5">
            <h2 className="text-xl font-serif-brand font-semibold text-[#592B40]">
              Próximamente nuestras marcas destacadas
            </h2>
            <p className="text-xs sm:text-sm text-[#7A4E63] leading-relaxed">
              Mientras tanto, explora todos nuestros productos de maquillaje y cuidado personal en el catálogo general.
            </p>
          </div>
          <a
            href="/"
            onClick={(e) => handleLinkClick(e, onNavigateHome)}
            className="btn-dulzara-primary inline-flex items-center justify-center gap-2 min-h-[40px] px-6 py-2.5 text-xs sm:text-sm font-semibold rounded-full transition-all"
          >
            <span className="leading-none">Explorar catálogo general</span>
            <ArrowRight className="w-4 h-4 shrink-0" />
          </a>
        </div>
      ) : filteredBrands.length === 0 ? (
        <div className="py-12 px-6 text-center bg-[#FFFDFB] rounded-3xl border border-[#DEC0CA]/55 space-y-3">
          <p className="text-sm font-medium text-[#592B40]">
            No encontramos marcas para "{brandFilter}".
          </p>
          <button
            type="button"
            onClick={() => setBrandFilter('')}
            className="btn-dulzara-secondary inline-flex items-center justify-center min-h-[38px] px-5 py-2.5 rounded-full text-xs font-semibold leading-none transition-colors cursor-pointer"
          >
            Ver todas las marcas
          </button>
        </div>
      ) : (
        <div>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3 sm:gap-4 lg:gap-5 animate-in fade-in duration-300">
            {visibleBrands.map((brand) => (
              <BrandLogoCard
                key={brand.id}
                brand={brand}
                onSelect={onSelectBrand}
                variant="directory"
              />
            ))}
          </div>

          <CatalogPaginationFooter
            visibleCount={visibleBrands.length}
            totalCount={filteredBrands.length}
            pageStep={brandsPagination.pageStep}
            remainingCount={brandsPagination.remainingCount}
            nextBatchSize={brandsPagination.nextBatchSize}
            progressPercent={brandsPagination.progressPercent}
            onLoadMore={brandsPagination.loadMore}
            scrollTopElementId="directorio-marcas"
            scrollTopLabel="Volver al inicio de marcas"
            itemNounPlural="marcas"
            itemNounSingular="marca"
            ctaLabel="Ver más marcas"
          />
        </div>
      )}
    </section>
  );
};
