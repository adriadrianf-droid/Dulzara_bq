import React, { useMemo, useRef, useEffect } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Product, ProductShade } from '../types/store';
import { isCatalogShadeAvailable } from '../utils/availability';
import { BeautyImage } from './BeautyImage';
import { SwatchCircle } from './SwatchCircle';

export interface GallerySlide {
  url: string;
  shade?: ProductShade;
  matchingShades: ProductShade[];
  label: string;
  isMain?: boolean;
}

export function buildProductGallerySlides(product: Product): GallerySlide[] {
  const shades = Array.isArray(product.shades) ? product.shades : [];
  const shadesByUrl = new Map<string, ProductShade[]>();

  for (const shade of shades) {
    const trimmed = String(shade.imageUrl || '').trim();
    if (!trimmed) continue;
    const existing = shadesByUrl.get(trimmed);
    if (existing) {
      existing.push(shade);
    } else {
      shadesByUrl.set(trimmed, [shade]);
    }
  }

  const slides: GallerySlide[] = [];
  const seenUrls = new Set<string>();
  let genericCount = 0;

  const pushSlide = (
    url?: string,
    options?: { isMain?: boolean; preferredShade?: ProductShade }
  ) => {
    const trimmed = String(url || '').trim();
    if (!trimmed || seenUrls.has(trimmed)) return;
    seenUrls.add(trimmed);

    const matchingShades = shadesByUrl.get(trimmed) || [];
    const primaryShade = options?.preferredShade || matchingShades[0];

    let label = primaryShade ? primaryShade.name : '';
    if (!label) {
      genericCount += 1;
      label = options?.isMain || genericCount === 1 ? 'Principal' : `Vista ${genericCount}`;
    }

    slides.push({
      url: trimmed,
      shade: primaryShade,
      matchingShades,
      label,
      isMain: options?.isMain,
    });
  };

  // 1. Main product cover photo
  pushSlide(product.imageUrl, { isMain: true });

  // 2. Additional product gallery photos
  if (Array.isArray(product.galleryImages)) {
    for (const extra of product.galleryImages) {
      pushSlide(extra);
    }
  }

  // 3. All shade photos so the customer can browse every single shade visually
  for (const shade of shades) {
    if (shade.imageUrl?.trim()) {
      pushSlide(shade.imageUrl, { preferredShade: shade });
    }
  }

  return slides;
}

interface ProductGalleryProps {
  product: Product;
  slides: GallerySlide[];
  activeIndex: number;
  selectedShade: ProductShade | null;
  variantLabel: string;
  hasDiscount: boolean;
  priority?: boolean;
  variant?: 'modal' | 'page';
  onChangeIndex: (index: number) => void;
  onSelectShade?: (shade: ProductShade) => void;
}

export const ProductGallery: React.FC<ProductGalleryProps> = ({
  product,
  slides,
  activeIndex,
  selectedShade,
  variantLabel,
  hasDiscount,
  priority = false,
  variant = 'page',
  onChangeIndex,
  onSelectShade,
}) => {
  const stripRef = useRef<HTMLDivElement | null>(null);
  const thumbRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const touchStartXRef = useRef<number | null>(null);

  const safeIndex =
    activeIndex >= 0 && activeIndex < slides.length ? activeIndex : 0;
  const activeSlide = slides[safeIndex];
  const displayImageUrl = activeSlide?.url || product.imageUrl;

  // If the current slide matches multiple shades and the selectedShade is one of them, show selectedShade
  const activeSlideShade: ProductShade | undefined = useMemo(() => {
    if (!activeSlide) return undefined;
    if (
      selectedShade &&
      activeSlide.matchingShades.some((s) => s.id === selectedShade.id)
    ) {
      return selectedShade;
    }
    return activeSlide.shade;
  }, [activeSlide, selectedShade]);

  const hasAnyShadePhotos = useMemo(
    () => slides.some((s) => Boolean(s.shade)),
    [slides]
  );

  // Smoothly keep the active thumbnail centered vertically inside the right rail without scrolling the page
  useEffect(() => {
    const strip = stripRef.current;
    const activeThumb = thumbRefs.current[safeIndex];
    if (!strip || !activeThumb) return;
    const targetTop =
      activeThumb.offsetTop - strip.clientHeight / 2 + activeThumb.clientHeight / 2;
    strip.scrollTo({
      top: Math.max(0, targetTop),
      behavior: 'smooth',
    });
  }, [safeIndex, product.id]);

  const navigateToIndex = (nextIndex: number) => {
    if (slides.length === 0) return;
    const normalized =
      ((nextIndex % slides.length) + slides.length) % slides.length;
    onChangeIndex(normalized);

    const targetSlide = slides[normalized];
    if (targetSlide?.shade && onSelectShade) {
      const alreadyMatching =
        selectedShade &&
        targetSlide.matchingShades.some((s) => s.id === selectedShade.id);
      if (!alreadyMatching) {
        onSelectShade(targetSlide.shade);
      }
    }
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    if (slides.length <= 1) return;
    touchStartXRef.current = e.touches[0]?.clientX ?? null;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (slides.length <= 1 || touchStartXRef.current === null) return;
    const endX = e.changedTouches[0]?.clientX;
    if (typeof endX !== 'number') return;
    const delta = endX - touchStartXRef.current;
    touchStartXRef.current = null;
    if (Math.abs(delta) > 40) {
      navigateToIndex(delta < 0 ? safeIndex + 1 : safeIndex - 1);
    }
  };

  const hasMultipleSlides = slides.length > 1;
  const activeSlideShadeAvailable = activeSlideShade
    ? isCatalogShadeAvailable(product, activeSlideShade)
    : true;

  const containerMaxWidth = hasMultipleSlides
    ? variant === 'modal'
      ? 'max-w-[440px] mx-auto w-full'
      : 'max-w-[490px] sm:max-w-[520px] mx-auto lg:mx-0 w-full'
    : variant === 'modal'
    ? 'max-w-[340px] mx-auto w-full'
    : 'max-w-[340px] sm:max-w-[400px] mx-auto lg:mx-0 w-full';

  const fadeFromClass =
    variant === 'modal'
      ? 'from-[#FFFDFB] via-[#FFFDFB]/80 to-transparent'
      : 'from-[#FCF8FA] via-[#FCF8FA]/80 to-transparent';

  return (
    <div className={`space-y-2.5 ${containerMaxWidth}`}>
      {/* Studio Side-by-Side Frame: Compact Main Photo Left + Vertical All-Shades Rail Right */}
      <div className="flex items-stretch gap-2.5 sm:gap-3.5">
        {/* Compact Main Product Photo */}
        <div className="flex-1 min-w-0">
          <div
            onTouchStart={handleTouchStart}
            onTouchEnd={handleTouchEnd}
            className={`relative w-full aspect-square overflow-hidden border border-[#DEC0CA]/50 bg-[#FBF5F7] shadow-md select-none ${
              variant === 'modal' ? 'rounded-2xl' : 'rounded-2xl sm:rounded-3xl'
            }`}
          >
            <BeautyImage
              src={displayImageUrl}
              alt={
                activeSlideShade
                  ? `${product.name} - ${activeSlideShade.name}`
                  : product.name
              }
              category={product.category}
              priority={priority}
              sizePreset="detail"
              className="w-full h-full object-cover animate-dulzara-fade"
            />

            {hasDiscount && (
              <div
                aria-label="Producto en descuento"
                className="absolute top-2.5 left-2.5 sm:top-3 sm:left-3 z-10 overflow-hidden inline-flex items-center justify-center gap-1.5 h-[26px] sm:h-[28px] px-3 rounded-full bg-gradient-to-r from-[#B85E7A] via-[#A64A67] to-[#913D58] text-[#FFFDFB] border border-[#FFFDFB]/50 ring-1 ring-[#592B40]/10 shadow-[0_6px_14px_-4px_rgba(89,43,64,0.28),inset_0_1px_0_rgba(255,253,251,0.38)] backdrop-blur-xs"
              >
                <span
                  aria-hidden="true"
                  className="font-serif text-[10.5px] text-[#F7DFE7] leading-none shrink-0"
                >
                  ✦
                </span>
                <span className="font-sans text-[10.5px] sm:text-[11px] font-semibold tracking-[0.03em] leading-none drop-shadow-[0_1px_1px_rgba(89,43,64,0.18)]">
                  Descuento
                </span>
              </div>
            )}

            {hasMultipleSlides && (
              <>
                <button
                  type="button"
                  onClick={() => navigateToIndex(safeIndex - 1)}
                  aria-label="Foto anterior"
                  className="absolute left-2 sm:left-2.5 top-1/2 -translate-y-1/2 z-10 w-8 h-8 rounded-full bg-[#FFFDFB]/95 hover:bg-[#F7ECEF] text-[#592B40] hover:text-[#A84B68] shadow-sm border border-[#DEC0CA]/55 flex items-center justify-center cursor-pointer transition-all active:scale-95"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => navigateToIndex(safeIndex + 1)}
                  aria-label="Foto siguiente"
                  className="absolute right-2 sm:right-2.5 top-1/2 -translate-y-1/2 z-10 w-8 h-8 rounded-full bg-[#FFFDFB]/95 hover:bg-[#F7ECEF] text-[#592B40] hover:text-[#A84B68] shadow-sm border border-[#DEC0CA]/55 flex items-center justify-center cursor-pointer transition-all active:scale-95"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </>
            )}
          </div>
        </div>

        {/* Matched-Height Vertical Shade Photos Rail on the RIGHT */}
        {hasMultipleSlides && (
          <div className="relative w-[74px] sm:w-[88px] lg:w-[94px] shrink-0">
            <div
              ref={stripRef}
              role="list"
              aria-label="Galería de imágenes y tonos"
              className="absolute inset-0 overflow-y-auto no-scrollbar flex flex-col gap-2 sm:gap-2.5 px-0.5 py-0.5"
            >
              {slides.map((slide, idx) => {
                const isActive = idx === safeIndex;
                const slideShade = slide.shade;
                const shadeAvailable = slideShade
                  ? isCatalogShadeAvailable(product, slideShade)
                  : true;
                const displayLabel = slideShade
                  ? slideShade.name.replace(/^0\d\s+/, '')
                  : slide.label;

                return (
                  <button
                    key={`${slide.url.slice(0, 32)}-${idx}`}
                    ref={(el) => {
                      thumbRefs.current[idx] = el;
                    }}
                    type="button"
                    role="listitem"
                    onClick={() => navigateToIndex(idx)}
                    aria-label={
                      slideShade
                        ? `Ver ${variantLabel.toLowerCase()} ${slideShade.name}`
                        : `Ver ${slide.label}`
                    }
                    aria-current={isActive ? 'true' : undefined}
                    className={`group/thumb w-full flex flex-col items-center gap-1 p-1 rounded-2xl transition-all duration-200 shrink-0 cursor-pointer focus:outline-none ${
                      isActive
                        ? 'bg-[#F7ECEF] ring-1 ring-[#A84B68]/55 shadow-2xs'
                        : 'hover:bg-[#FBF5F7]'
                    }`}
                  >
                    <div
                      className={`relative w-full aspect-square rounded-xl overflow-hidden border-[1.5px] transition-all duration-200 bg-[#FBF5F7] ${
                        isActive
                          ? 'border-[#A84B68] shadow-xs'
                          : 'border-[#DEC0CA]/45 opacity-85 group-hover/thumb:opacity-100 group-hover/thumb:border-[#DEC0CA]'
                      }`}
                    >
                      <img
                        src={slide.url}
                        alt={
                          slideShade
                            ? `${product.name} - ${slideShade.name}`
                            : `${product.name} ${slide.label}`
                        }
                        loading="lazy"
                        decoding="async"
                        className={`w-full h-full object-cover transition-transform duration-250 group-hover/thumb:scale-105 ${
                          !shadeAvailable ? 'opacity-55 grayscale-[30%]' : ''
                        }`}
                      />
                      {!shadeAvailable && (
                        <span className="absolute inset-x-0 bottom-0 bg-[#A6203F]/90 text-white text-[8px] font-semibold text-center py-0.5 leading-none">
                          Agotado
                        </span>
                      )}
                    </div>

                    {/* Clear Shade / Photo Label Directly Underneath Each Thumbnail */}
                    <div className="w-full flex items-center justify-center gap-1 px-0.5 min-w-0">
                      {slideShade && (
                        <SwatchCircle
                          colorHex={slideShade.colorHex}
                          finish={slideShade.finish}
                          stock={slideShade.stock}
                          isAvailable={shadeAvailable}
                          size="xs"
                          className="w-2.5 h-2.5 shrink-0"
                        />
                      )}
                      <span
                        className={`text-[9.5px] sm:text-[10px] leading-tight truncate transition-colors ${
                          isActive
                            ? 'font-semibold text-[#592B40]'
                            : 'font-medium text-[#7A4E63] group-hover/thumb:text-[#592B40]'
                        }`}
                        title={slideShade ? slideShade.name : slide.label}
                      >
                        {displayLabel}
                      </span>
                    </div>
                  </button>
                );
              })}
              {/* Extra bottom breathing space so the last item clears the subtle scroll fade */}
              {slides.length > 3 && <div className="h-4 shrink-0" aria-hidden="true" />}
            </div>

            {slides.length > 3 && (
              <div
                aria-hidden="true"
                className={`pointer-events-none absolute inset-x-0 bottom-0 h-7 bg-gradient-to-t ${fadeFromClass}`}
              />
            )}
          </div>
        )}
      </div>

      {/* Live Shade / View Caption Bar Directly Underneath Main Photo */}
      {(hasMultipleSlides || activeSlideShade) && (
        <div className="flex items-center justify-between gap-3 px-3.5 py-2 rounded-2xl bg-[#FBF5F7] border border-[#DEC0CA]/50">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            {activeSlideShade ? (
              <>
                <SwatchCircle
                  colorHex={activeSlideShade.colorHex}
                  finish={activeSlideShade.finish}
                  name={activeSlideShade.name}
                  stock={activeSlideShade.stock}
                  isAvailable={activeSlideShadeAvailable}
                  size="sm"
                  className="ring-[1.5px] ring-[#FFFDFB] shadow-2xs"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="text-[10.5px] font-medium text-[#7A4E63] shrink-0">
                      {variantLabel}:
                    </span>
                    <span className="text-xs font-semibold text-[#592B40] truncate">
                      {activeSlideShade.name}
                    </span>
                    {!activeSlideShadeAvailable && (
                      <span className="text-[10px] font-medium text-[#A6203F] italic shrink-0">
                        · Agotado
                      </span>
                    )}
                  </div>
                  {activeSlideShade.hint && (
                    <p className="text-[10.5px] text-[#7A4E63] truncate leading-snug">
                      {activeSlideShade.hint}
                    </p>
                  )}
                </div>
              </>
            ) : (
              <div className="flex items-center gap-1.5 min-w-0 text-xs">
                <span className="font-semibold text-[#592B40] truncate">
                  {activeSlide?.isMain ? 'Vista principal' : activeSlide?.label || 'Galería'}
                </span>
                {hasAnyShadePhotos && (
                  <span className="text-[11px] text-[#7A4E63] truncate hidden sm:inline">
                    · Elige un {variantLabel.toLowerCase()} a la derecha
                  </span>
                )}
              </div>
            )}
          </div>

          {hasMultipleSlides && (
            <span className="text-[11px] font-semibold text-[#A84B68] tabular-nums shrink-0">
              {safeIndex + 1} / {slides.length}
            </span>
          )}
        </div>
      )}
    </div>
  );
};
