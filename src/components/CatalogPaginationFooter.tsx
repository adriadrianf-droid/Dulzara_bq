import React, { useState, useEffect, useCallback } from 'react';
import { ChevronDown, ArrowUp } from 'lucide-react';

export function getResponsivePageStep(desktopStep = 15, mobileStep = 12): number {
  return typeof window !== 'undefined' && window.innerWidth >= 1024
    ? desktopStep
    : mobileStep;
}

export function useProgressivePagination(
  totalCount: number,
  resetKey: string,
  options?: { desktopStep?: number; mobileStep?: number }
) {
  const desktopStep = options?.desktopStep ?? 15;
  const mobileStep = options?.mobileStep ?? 12;

  const [pageStep, setPageStep] = useState<number>(() =>
    getResponsivePageStep(desktopStep, mobileStep)
  );
  const [visibleCount, setVisibleCount] = useState<number>(() =>
    getResponsivePageStep(desktopStep, mobileStep)
  );
  const [revealedBatchStart, setRevealedBatchStart] = useState<number>(-1);

  useEffect(() => {
    const handleResize = () => {
      const nextStep = getResponsivePageStep(desktopStep, mobileStep);
      setPageStep((prevStep) => {
        if (prevStep !== nextStep) {
          setVisibleCount((prevCount) => (prevCount <= prevStep ? nextStep : prevCount));
        }
        return nextStep;
      });
    };
    window.addEventListener('resize', handleResize, { passive: true });
    return () => window.removeEventListener('resize', handleResize);
  }, [desktopStep, mobileStep]);

  useEffect(() => {
    setVisibleCount(pageStep);
    setRevealedBatchStart(-1);
  }, [resetKey, pageStep]);

  const effectiveVisibleCount = Math.min(totalCount, visibleCount);
  const remainingCount = Math.max(0, totalCount - effectiveVisibleCount);
  const nextBatchSize = Math.min(pageStep, remainingCount);
  const progressPercent =
    totalCount > 0 ? Math.min(100, Math.round((effectiveVisibleCount / totalCount) * 100)) : 100;

  const loadMore = useCallback(() => {
    setRevealedBatchStart(effectiveVisibleCount);
    setVisibleCount((prev) => prev + pageStep);
  }, [effectiveVisibleCount, pageStep]);

  return {
    visibleCount: effectiveVisibleCount,
    pageStep,
    revealedBatchStart,
    remainingCount,
    nextBatchSize,
    progressPercent,
    loadMore,
  };
}

interface CatalogPaginationFooterProps {
  visibleCount: number;
  totalCount: number;
  pageStep: number;
  remainingCount: number;
  nextBatchSize: number;
  progressPercent: number;
  onLoadMore: () => void;
  scrollTopElementId?: string;
  scrollTopLabel?: string;
  itemNounPlural?: string;
  itemNounSingular?: string;
  ctaLabel?: string;
}

export const CatalogPaginationFooter: React.FC<CatalogPaginationFooterProps> = ({
  visibleCount,
  totalCount,
  pageStep,
  remainingCount,
  nextBatchSize,
  progressPercent,
  onLoadMore,
  scrollTopElementId = 'catalogo',
  scrollTopLabel = 'Volver al inicio del catálogo',
  itemNounPlural = 'productos',
  itemNounSingular = 'tesoro',
  ctaLabel = 'Ver más productos',
}) => {
  if (remainingCount > 0) {
    return (
      <div className="mt-10 sm:mt-12 pt-2 flex flex-col items-center text-center">
        {/* Editorial hairline motif */}
        <div className="w-full max-w-sm flex items-center gap-3 mb-3.5">
          <span className="h-px flex-1 bg-gradient-to-r from-transparent via-[#E8BFCB]/75 to-[#E8BFCB]" />
          <span
            className="text-[11px] text-[#B9788B] font-serif leading-none select-none"
            aria-hidden="true"
          >
            ✦
          </span>
          <span className="h-px flex-1 bg-gradient-to-l from-transparent via-[#E8BFCB]/75 to-[#E8BFCB]" />
        </div>

        {/* Clean unboxed progress metadata */}
        <p className="text-xs sm:text-[13px] text-[#382A30]/75 font-medium tabular-nums">
          Mostrando <strong className="text-[#382A30] font-semibold">{visibleCount}</strong> de{' '}
          <strong className="text-[#382A30] font-semibold">{totalCount}</strong> {itemNounPlural}
          <span className="mx-1.5 text-[#B9788B]/70" aria-hidden="true">
            ·
          </span>
          <span className="text-[#8F5769]">
            {remainingCount === 1
              ? `1 ${itemNounSingular} más por descubrir`
              : `${remainingCount} más por descubrir`}
          </span>
        </p>

        {/* Slim silky progress bar */}
        <div
          className="mt-2.5 mb-5 w-48 sm:w-60 h-1 rounded-full bg-[#F5E2E7] overflow-hidden"
          role="progressbar"
          aria-valuenow={visibleCount}
          aria-valuemin={0}
          aria-valuemax={totalCount}
          aria-label="Progreso del catálogo explorado"
        >
          <div
            className="h-full rounded-full bg-gradient-to-r from-[#E2A9BA] via-[#B9788B] to-[#98596C] transition-[width] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]"
            style={{ width: `${progressPercent}%` }}
          />
        </div>

        {/* Signature Animated "Ver más" CTA */}
        <button
          type="button"
          onClick={onLoadMore}
          className="group relative overflow-hidden inline-flex items-center justify-center gap-3 pl-6 pr-3 py-2.5 min-h-[46px] rounded-full bg-gradient-to-r from-[#B9788B] via-[#A66276] to-[#B9788B] text-white text-sm font-semibold tracking-[0.01em] shadow-[0_10px_26px_-8px_rgba(166,98,118,0.58)] hover:shadow-[0_16px_32px_-8px_rgba(166,98,118,0.72)] hover:-translate-y-0.5 active:translate-y-0 active:scale-[0.98] transition-[transform,box-shadow] duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#B9788B] cursor-pointer animate-dulzara-cta-halo"
        >
          {/* Silk light sheen sweep */}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 -left-1/3 w-1/3 bg-gradient-to-r from-transparent via-white/30 to-transparent animate-dulzara-cta-sheen"
          />

          <span className="relative z-10 whitespace-nowrap">{ctaLabel}</span>

          <span className="relative z-10 text-xs font-medium text-white/85 tabular-nums whitespace-nowrap">
            +{nextBatchSize}
          </span>

          <span
            aria-hidden="true"
            className="relative z-10 w-7 h-7 rounded-full bg-white/18 group-hover:bg-white/28 flex items-center justify-center transition-colors duration-200"
          >
            <ChevronDown className="w-4 h-4 text-white animate-dulzara-nudge transition-transform duration-200 group-hover:translate-y-0.5" />
          </span>
        </button>
      </div>
    );
  }

  if (totalCount > pageStep) {
    return (
      <div className="mt-9 sm:mt-11 pt-2 flex flex-col items-center text-center gap-2.5">
        <div className="w-full max-w-xs flex items-center gap-3">
          <span className="h-px flex-1 bg-gradient-to-r from-transparent via-[#E8BFCB]/70 to-[#E8BFCB]" />
          <span
            className="text-[11px] text-[#B9788B] font-serif leading-none select-none"
            aria-hidden="true"
          >
            ✦
          </span>
          <span className="h-px flex-1 bg-gradient-to-l from-transparent via-[#E8BFCB]/70 to-[#E8BFCB]" />
        </div>
        <p className="text-xs text-[#382A30]/65 font-medium tabular-nums">
          Has visto los {totalCount} {itemNounPlural} de esta selección
        </p>
        <button
          type="button"
          onClick={() => {
            const el = document.getElementById(scrollTopElementId);
            if (el) {
              el.scrollIntoView({ behavior: 'smooth', block: 'start' });
            } else {
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }
          }}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#8F5769] hover:text-[#382A30] transition-colors py-1 px-2 cursor-pointer"
        >
          <ArrowUp className="w-3.5 h-3.5" />
          <span>{scrollTopLabel}</span>
        </button>
      </div>
    );
  }

  return null;
};
