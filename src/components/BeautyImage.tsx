import React, { useState, useEffect, useMemo } from 'react';
import { Sparkles, Heart, Droplets, Eye, Package } from 'lucide-react';
import {
  getResponsiveCloudinaryImage,
  type CloudinaryImagePreset,
} from '../utils/imageStorage';

interface BeautyImageProps {
  src: string;
  alt: string;
  className?: string;
  category?: string;
  priority?: boolean;
  sizePreset?: CloudinaryImagePreset;
  width?: number;
  height?: number;
}

export const BeautyImage: React.FC<BeautyImageProps> = React.memo(({
  src,
  alt,
  className = '',
  category,
  priority = false,
  sizePreset = 'card',
  width,
  height,
}) => {
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    setHasError(false);
  }, [src]);

  // Pick an icon based on category for genuine error states
  const renderCategoryIcon = () => {
    switch (category) {
      case 'Skincare y Cuidado':
      case 'skincare':
      case 'cuidado-corporal':
        return <Droplets className="w-8 h-8 text-[#B9788B]/70" />;
      case 'Labios':
      case 'labios':
        return <Heart className="w-8 h-8 text-[#B9788B]/70" />;
      case 'Ojos y Cejas':
      case 'ojos':
        return <Eye className="w-8 h-8 text-[#B9788B]/70" />;
      case 'Rostro':
      case 'maquillaje':
        return <Sparkles className="w-8 h-8 text-[#B9788B]/70" />;
      case 'Kits y Accesorios':
      case 'accesorios':
        return <Package className="w-8 h-8 text-[#B9788B]/70" />;
      default:
        return <Package className="w-8 h-8 text-[#B9788B]/70" />;
    }
  };

  const cleanSrc = typeof src === 'string' ? src.trim() : '';
  const responsive = useMemo(
    () => getResponsiveCloudinaryImage(cleanSrc, sizePreset),
    [cleanSrc, sizePreset]
  );
  const showFallback = hasError || !responsive.src;

  return (
    <div className={`relative overflow-hidden bg-[#F7E5E9]/40 flex items-center justify-center ${className}`}>
      {/* Resilient Fallback Container: ONLY shown on empty src or genuine image loading errors */}
      {showFallback && (
        <div
          className="absolute inset-0 flex flex-col items-center justify-center p-4 text-center z-10 animate-in fade-in duration-300 bg-[radial-gradient(circle_at_50%_40%,#FFFDF9_0%,#F7E5E9_70%,#E8BFCB_100%)]"
        >
          <div className="w-16 h-16 rounded-full bg-white/80 shadow-sm flex items-center justify-center mb-2 border border-[#E8BFCB]/50">
            {renderCategoryIcon()}
          </div>
          <span className="text-[11px] uppercase tracking-wider text-[#B9788B] font-semibold">
            DULZARA BEAUTY
          </span>
          <span className="text-xs text-[#382A30]/80 font-serif-brand italic line-clamp-1 mt-0.5 max-w-[85%]">
            {alt}
          </span>
        </div>
      )}

      {/* Actual Image: loads immediately without text flash or artificial opacity hiding */}
      {!showFallback && (
        <img
          key={responsive.src}
          src={responsive.src}
          srcSet={responsive.srcSet}
          sizes={responsive.sizes}
          alt={alt}
          width={width}
          height={height}
          referrerPolicy="no-referrer"
          loading={priority ? 'eager' : 'lazy'}
          decoding={priority ? 'sync' : 'async'}
          fetchPriority={priority ? 'high' : 'auto'}
          onError={() => setHasError(true)}
          className="w-full h-full object-cover transition-transform duration-500 ease-out group-hover:scale-105 animate-dulzara-fade"
        />
      )}
    </div>
  );
});
