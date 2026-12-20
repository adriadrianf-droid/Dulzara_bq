import React from 'react';
import { Brand } from '../types/store';
import { getBrandSlug } from '../utils/seo';
import { useBrandLogoBackdrop } from '../utils/brandLogoBackdrop';

interface BrandLogoStageProps {
  logoUrl: string;
  brandName: string;
  className?: string;
  imgClassName?: string;
  showHoverSheen?: boolean;
  loading?: 'lazy' | 'eager';
}

export const BrandLogoStage: React.FC<BrandLogoStageProps> = ({
  logoUrl,
  brandName,
  className = '',
  imgClassName = '',
  showHoverSheen = false,
  loading = 'lazy',
}) => {
  const backdrop = useBrandLogoBackdrop(logoUrl);

  return (
    <div
      style={{ backgroundColor: backdrop.backgroundColor }}
      className={`relative flex items-center justify-center overflow-hidden transition-colors duration-300 ${className}`}
    >
      {/* Ambient edge-bleed layer only for gradient/photographic logos without a uniform border */}
      {backdrop.mode === 'ambient-bleed' && logoUrl && (
        <img
          src={logoUrl}
          alt=""
          aria-hidden="true"
          loading={loading}
          decoding="async"
          referrerPolicy="no-referrer"
          className="pointer-events-none absolute inset-0 w-full h-full object-cover scale-125 blur-2xl opacity-75 saturate-110 select-none"
        />
      )}

      {/* Subtle satin light sweep on hover */}
      {showHoverSheen && (
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute inset-y-0 left-0 w-1/2 -translate-x-[170%] skew-x-[-20deg] group-hover:translate-x-[320%] transition-transform duration-700 ease-out bg-gradient-to-r from-transparent ${
            backdrop.isDark ? 'via-white/18' : 'via-white/55'
          } to-transparent z-20`}
        />
      )}

      <img
        src={logoUrl}
        alt={`Logotipo de ${brandName}`}
        loading={loading}
        decoding="async"
        referrerPolicy="no-referrer"
        className={`relative z-10 max-w-full max-h-full w-auto h-auto object-contain select-none ${imgClassName}`}
      />
    </div>
  );
};

interface BrandLogoCardProps {
  brand: Brand;
  onSelect: (brand: Brand) => void;
  variant?: 'showcase' | 'directory' | 'compact';
  className?: string;
}

export const BrandLogoCard: React.FC<BrandLogoCardProps> = ({
  brand,
  onSelect,
  variant = 'showcase',
  className = '',
}) => {
  const slug = getBrandSlug(brand);

  const handleClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
      return;
    }
    e.preventDefault();
    onSelect(brand);
  };

  if (variant === 'compact') {
    return (
      <a
        href={`/marcas/${slug}`}
        onClick={handleClick}
        className={`group relative flex flex-col overflow-hidden bg-[#FFFDFB] rounded-2xl border border-[#DEC0CA]/55 hover:border-[#A84B68]/85 shadow-[0_2px_10px_-6px_rgba(89,43,64,0.08)] hover:shadow-[0_8px_18px_-10px_rgba(168,75,104,0.24)] transition-all duration-200 active:scale-[0.98] text-center ${className}`}
      >
        <BrandLogoStage
          logoUrl={brand.logoUrl}
          brandName={brand.name}
          className="w-full aspect-[16/10] p-3"
          imgClassName="group-hover:scale-[1.05] transition-transform duration-250 ease-out"
        />
        <div className="w-full bg-[#FFFDFB] group-hover:bg-[#FBF5F7]/75 border-t border-[#DEC0CA]/30 px-2 py-2 flex items-center justify-center transition-colors duration-200">
          <span className="text-xs font-serif-brand font-semibold text-[#592B40] group-hover:text-[#A84B68] transition-colors text-center leading-snug line-clamp-1">
            {brand.name}
          </span>
        </div>
      </a>
    );
  }

  if (variant === 'showcase') {
    return (
      <a
        href={`/marcas/${slug}`}
        onClick={handleClick}
        className={`group relative flex flex-col overflow-hidden bg-[#FFFDFB] rounded-2xl border border-[#DEC0CA]/55 hover:border-[#A84B68]/85 shadow-[0_2px_10px_-6px_rgba(89,43,64,0.08)] hover:shadow-[0_12px_24px_-12px_rgba(168,75,104,0.26)] hover:-translate-y-0.5 transition-all duration-250 text-center focus:outline-none focus-visible:ring-2 focus-visible:ring-[#8F3B56]/55 active:scale-[0.99] ${className}`}
      >
        {/* Full-bleed adaptive studio logo stage */}
        <BrandLogoStage
          logoUrl={brand.logoUrl}
          brandName={brand.name}
          showHoverSheen={true}
          className="w-full h-[64px] sm:h-[70px] lg:h-[74px] px-3.5 py-2.5"
          imgClassName="group-hover:scale-[1.05] transition-transform duration-300 ease-out"
        />

        {/* Editorial porcelain nameplate */}
        <div className="relative w-full bg-[#FFFDFB] group-hover:bg-[#FBF5F7]/75 border-t border-[#DEC0CA]/30 px-2.5 py-2 flex items-center justify-center transition-colors duration-250">
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-0 left-1/2 -translate-x-1/2 -translate-y-1/2 w-6 group-hover:w-12 h-[1.5px] rounded-full bg-gradient-to-r from-transparent via-[#A84B68]/80 to-transparent opacity-0 group-hover:opacity-100 transition-all duration-300"
          />
          <h3 className="w-full px-0.5 text-[12.5px] sm:text-[13px] font-serif-brand font-semibold tracking-[0.01em] text-[#592B40] group-hover:text-[#A84B68] transition-colors leading-snug line-clamp-1">
            {brand.name}
          </h3>
        </div>
      </a>
    );
  }

  return (
    <a
      href={`/marcas/${slug}`}
      onClick={handleClick}
      className={`group relative flex flex-col overflow-hidden bg-[#FFFDFB] rounded-2xl sm:rounded-3xl border border-[#DEC0CA]/55 hover:border-[#A84B68]/85 shadow-[0_3px_14px_-6px_rgba(89,43,64,0.08)] hover:shadow-[0_16px_32px_-14px_rgba(168,75,104,0.26)] hover:-translate-y-1 transition-all duration-300 ease-out text-center focus:outline-none focus-visible:ring-2 focus-visible:ring-[#8F3B56]/55 active:scale-[0.99] ${className}`}
    >
      {/* Seamless full-bleed adaptive logo stage (matches each logo's exact native backdrop) */}
      <BrandLogoStage
        logoUrl={brand.logoUrl}
        brandName={brand.name}
        showHoverSheen={true}
        className="w-full aspect-[16/10] p-5 sm:p-6"
        imgClassName="group-hover:scale-[1.06] transition-transform duration-300 ease-out"
      />

      {/* Editorial porcelain nameplate */}
      <div className="relative w-full bg-[#FFFDFB] group-hover:bg-[#FBF5F7]/70 border-t border-[#DEC0CA]/35 px-3.5 py-3 sm:px-4 sm:py-3.5 flex items-center justify-center transition-colors duration-250">
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-0 left-1/2 -translate-x-1/2 -translate-y-1/2 w-8 group-hover:w-16 h-[1.5px] rounded-full bg-gradient-to-r from-transparent via-[#A84B68]/80 to-transparent opacity-0 group-hover:opacity-100 transition-all duration-300"
        />
        <h3 className="text-sm sm:text-[15px] font-serif-brand font-semibold text-[#592B40] group-hover:text-[#A84B68] transition-colors leading-snug line-clamp-1">
          {brand.name}
        </h3>
      </div>
    </a>
  );
};
