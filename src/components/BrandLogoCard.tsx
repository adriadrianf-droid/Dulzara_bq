import React from 'react';
import { Brand } from '../types/store';
import { getBrandSlug } from '../utils/seo';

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
        className={`group flex flex-col items-center bg-white hover:bg-[#FFF9FB] rounded-2xl border border-[#E8BFCB]/65 hover:border-[#B9788B] p-2.5 shadow-[0_2px_10px_-6px_rgba(56,42,48,0.1)] hover:shadow-[0_8px_18px_-10px_rgba(185,120,139,0.32)] transition-all duration-200 active:scale-[0.98] ${className}`}
      >
        <div className="w-full aspect-[16/10] rounded-xl bg-[#FFFDF9] border border-[#F5E4EA] flex items-center justify-center p-2.5 overflow-hidden">
          <img
            src={brand.logoUrl}
            alt={`Logotipo de ${brand.name}`}
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            className="max-w-full max-h-full w-auto h-auto object-contain group-hover:scale-[1.04] transition-transform duration-200"
          />
        </div>
        <span className="mt-2 text-xs font-serif-brand font-semibold text-[#382A30] group-hover:text-[#B9788B] transition-colors text-center line-clamp-1">
          {brand.name}
        </span>
      </a>
    );
  }

  const isDirectory = variant === 'directory';

  return (
    <a
      href={`/marcas/${slug}`}
      onClick={handleClick}
      className={`group flex flex-col items-center justify-between bg-white hover:bg-[#FFFAFC] rounded-2xl sm:rounded-3xl border border-[#E8BFCB]/55 hover:border-[#B9788B]/85 ${
        isDirectory ? 'p-3.5 sm:p-5' : 'p-3 sm:p-4'
      } shadow-[0_2px_12px_-6px_rgba(56,42,48,0.08)] hover:shadow-[0_12px_26px_-12px_rgba(185,120,139,0.32)] hover:-translate-y-0.5 transition-all duration-200 text-center focus:outline-none focus-visible:ring-2 focus-visible:ring-[#B9788B]/50 ${className}`}
    >
      {/* Clean luminous pedestal showcasing the brand's original logo */}
      <div
        className={`w-full aspect-[16/10] rounded-xl sm:rounded-2xl bg-[#FFFDF9] border border-[#F6E6EC] group-hover:border-[#E8BFCB]/75 flex items-center justify-center ${
          isDirectory ? 'p-4 sm:p-5' : 'p-3.5 sm:p-4'
        } overflow-hidden transition-colors duration-200`}
      >
        <img
          src={brand.logoUrl}
          alt={`Logotipo de ${brand.name}`}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          className="max-w-full max-h-full w-auto h-auto object-contain group-hover:scale-[1.05] transition-transform duration-300 ease-out"
        />
      </div>

      {/* Brand name cleanly framed below logo */}
      <div className={`${isDirectory ? 'pt-3.5' : 'pt-2.5 sm:pt-3'} w-full px-1`}>
        <h3
          className={`${
            isDirectory ? 'text-sm sm:text-base' : 'text-[13px] sm:text-sm'
          } font-serif-brand font-semibold text-[#382A30] group-hover:text-[#B9788B] transition-colors leading-snug line-clamp-1`}
        >
          {brand.name}
        </h3>
      </div>
    </a>
  );
};
