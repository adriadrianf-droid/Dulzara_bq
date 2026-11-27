import React, { useRef, useState, useEffect, useCallback } from 'react';
import { ArrowRight, ChevronLeft, ChevronRight } from 'lucide-react';
import { Brand } from '../types/store';
import { BrandLogoCard } from './BrandLogoCard';

interface HomeBrandsShowcaseProps {
  brands: Brand[];
  onSelectBrand: (brand: Brand) => void;
  onNavigateBrands: () => void;
}

export const HomeBrandsShowcase: React.FC<HomeBrandsShowcaseProps> = ({
  brands,
  onSelectBrand,
  onNavigateBrands,
}) => {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const useCarousel = brands.length > 6;

  const updateScrollButtons = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 6);
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 6);
  }, []);

  useEffect(() => {
    if (!useCarousel) return;
    updateScrollButtons();
    const el = scrollRef.current;
    if (!el) return;
    el.addEventListener('scroll', updateScrollButtons, { passive: true });
    window.addEventListener('resize', updateScrollButtons, { passive: true });
    return () => {
      el.removeEventListener('scroll', updateScrollButtons);
      window.removeEventListener('resize', updateScrollButtons);
    };
  }, [useCarousel, brands.length, updateScrollButtons]);

  if (brands.length === 0) return null;

  const handleLinkClick = (
    e: React.MouseEvent<HTMLAnchorElement>,
    callback: () => void
  ) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    callback();
  };

  const scrollByAmount = (direction: 'left' | 'right') => {
    const el = scrollRef.current;
    if (!el) return;
    const distance = Math.max(240, el.clientWidth * 0.72);
    el.scrollBy({
      left: direction === 'left' ? -distance : distance,
      behavior: 'smooth',
    });
  };

  // Adaptive grid columns when displaying <= 6 brands cleanly without awkward voids
  const desktopGridCols =
    brands.length === 1
      ? 'grid-cols-2 sm:grid-cols-2 lg:grid-cols-3'
      : brands.length === 2
      ? 'grid-cols-2 sm:grid-cols-2 lg:grid-cols-4'
      : brands.length === 3
      ? 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-3'
      : brands.length === 4
      ? 'grid-cols-2 sm:grid-cols-4 lg:grid-cols-4'
      : brands.length === 5
      ? 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-5'
      : 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-6';

  return (
    <section
      aria-labelledby="home-brands-heading"
      className="bg-gradient-to-b from-[#FFFDF9] via-[#FDF7F9] to-[#FFFDF9] border-b border-[#E8BFCB]/35 py-7 sm:py-9 lg:py-11"
    >
      <div className="max-w-7xl mx-auto px-3.5 sm:px-6 lg:px-8 space-y-5 sm:space-y-6">
        {/* Editorial Section Header */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div className="space-y-1">
            <span className="inline-flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#B9788B]">
              <span
                aria-hidden="true"
                className="w-4 h-[1.5px] bg-[#B9788B]/60 rounded-full"
              />
              <span>Descubre tus favoritas</span>
              <span aria-hidden="true" className="text-[10px] font-serif">
                ✦
              </span>
            </span>
            <h2
              id="home-brands-heading"
              className="text-xl sm:text-2xl lg:text-[28px] font-serif-brand font-semibold text-[#382A30] leading-tight text-balance"
            >
              Belleza de las marcas que amas
            </h2>
          </div>

          <div className="flex items-center gap-3 self-start sm:self-auto">
            {useCarousel && (
              <div className="hidden md:flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => scrollByAmount('left')}
                  disabled={!canScrollLeft}
                  aria-label="Ver marcas anteriores"
                  className="w-8 h-8 rounded-full bg-white border border-[#E8BFCB]/80 hover:border-[#B9788B] text-[#382A30] disabled:opacity-35 disabled:cursor-default flex items-center justify-center transition-colors cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => scrollByAmount('right')}
                  disabled={!canScrollRight}
                  aria-label="Ver más marcas"
                  className="w-8 h-8 rounded-full bg-white border border-[#E8BFCB]/80 hover:border-[#B9788B] text-[#382A30] disabled:opacity-35 disabled:cursor-default flex items-center justify-center transition-colors cursor-pointer"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            )}

            <a
              href="/marcas"
              onClick={(e) => handleLinkClick(e, onNavigateBrands)}
              className="group inline-flex items-center gap-1.5 text-xs sm:text-[13px] font-semibold text-[#9A5A6D] hover:text-[#382A30] transition-colors whitespace-nowrap"
            >
              <span>Explorar todas las marcas</span>
              <ArrowRight className="w-3.5 h-3.5 text-[#B9788B] group-hover:translate-x-0.5 transition-transform" />
            </a>
          </div>
        </div>

        {/* Adaptive Grid or Smooth Horizontal Carousel */}
        {useCarousel ? (
          <div className="relative">
            <div
              ref={scrollRef}
              className="flex items-stretch gap-3 sm:gap-4 overflow-x-auto no-scrollbar snap-x snap-mandatory pb-1"
            >
              {brands.map((brand) => (
                <div
                  key={brand.id}
                  className="snap-start shrink-0 w-[150px] sm:w-[178px] lg:w-[192px]"
                >
                  <BrandLogoCard
                    brand={brand}
                    onSelect={onSelectBrand}
                    variant="showcase"
                    className="h-full"
                  />
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className={`grid ${desktopGridCols} gap-3 sm:gap-4`}>
            {brands.map((brand) => (
              <BrandLogoCard
                key={brand.id}
                brand={brand}
                onSelect={onSelectBrand}
                variant="showcase"
              />
            ))}
          </div>
        )}
      </div>
    </section>
  );
};
