import React, { useState, useRef, useEffect } from 'react';
import { ShoppingBag, Eye, Check, X } from 'lucide-react';
import { Product, ProductShade, SelectedShade } from '../types/store';
import { formatCOP, getVariantLabel } from '../utils/formatters';
import { getProductSlug } from '../utils/seo';
import {
  isCatalogProductAvailable,
  isCatalogShadeAvailable,
} from '../utils/availability';
import { BeautyImage } from './BeautyImage';
import { SwatchCircle } from './SwatchCircle';

interface ProductCardProps {
  product: Product;
  brandName?: string;
  onAddToCart: (product: Product, selectedShade?: SelectedShade) => void;
  onQuickView: (product: Product) => void;
  onOpenProduct?: (product: Product) => void;
  isItemInCart?: boolean;
}

export const ProductCard: React.FC<ProductCardProps> = React.memo(({
  product,
  brandName,
  onAddToCart,
  onQuickView,
  onOpenProduct,
  isItemInCart = false,
}) => {
  const openProductHandler = onOpenProduct || onQuickView;
  const hasShades = Array.isArray(product.shades) && product.shades.length > 0;
  const variantLabel = getVariantLabel(product.variantType);

  const [selectedShade, setSelectedShade] = useState<ProductShade | null>(null);
  const [hoveredShade, setHoveredShade] = useState<ProductShade | null>(null);
  const [showQuickSelect, setShowQuickSelect] = useState(false);
  const [isJustAdded, setIsJustAdded] = useState(false);
  const addedTimerRef = useRef<number | null>(null);

  // Keep selectedShade synchronized if product shades are updated in real time
  useEffect(() => {
    setSelectedShade((prev) => {
      if (!prev || !product.shades || product.shades.length === 0) return null;
      return product.shades.find((s) => s.id === prev.id) || null;
    });
  }, [product.shades]);

  useEffect(() => {
    return () => {
      if (addedTimerRef.current !== null) {
        window.clearTimeout(addedTimerRef.current);
      }
    };
  }, []);

  const isOutOfStock = !isCatalogProductAvailable(product);

  // Preview shade shown only when selected/hovered or as a subtle single-line hint
  const displayShade =
    selectedShade ||
    hoveredShade ||
    (hasShades
      ? product.shades!.find((s) => isCatalogShadeAvailable(product, s)) ||
        product.shades![0]
      : null);

  // Dynamic card image if chosen shade has its own imageUrl
  const activeImageUrl =
    selectedShade?.imageUrl?.trim() ? selectedShade.imageUrl : product.imageUrl;

  const triggerAddedFeedback = () => {
    if (addedTimerRef.current !== null) {
      window.clearTimeout(addedTimerRef.current);
    }
    setIsJustAdded(true);
    addedTimerRef.current = window.setTimeout(() => {
      setIsJustAdded(false);
      addedTimerRef.current = null;
    }, 1300);
  };

  const handleSelectShadeOnCard = (
    e: React.MouseEvent,
    shade: ProductShade
  ) => {
    e.stopPropagation();
    if (!isCatalogShadeAvailable(product, shade)) return;
    setSelectedShade(shade);
    setShowQuickSelect(false);
  };

  const handleQuickSelectPick = (
    e: React.MouseEvent,
    shade: ProductShade
  ) => {
    e.stopPropagation();
    if (!isCatalogShadeAvailable(product, shade)) return;
    setSelectedShade(shade);
    setShowQuickSelect(false);
    onAddToCart(product, {
      id: shade.id,
      name: shade.name,
      colorHex: shade.colorHex,
      finish: shade.finish,
    });
    triggerAddedFeedback();
  };

  const handleAddClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isOutOfStock) return;

    if (hasShades) {
      if (!selectedShade) {
        setShowQuickSelect(true);
        return;
      }
      if (!isCatalogShadeAvailable(product, selectedShade)) {
        setShowQuickSelect(true);
        return;
      }
      onAddToCart(product, {
        id: selectedShade.id,
        name: selectedShade.name,
        colorHex: selectedShade.colorHex,
        finish: selectedShade.finish,
      });
      triggerAddedFeedback();
      return;
    }

    onAddToCart(product);
    triggerAddedFeedback();
  };

  const hasDiscount =
    Boolean(product.originalPrice) && product.originalPrice! > product.price;

  const visibleSwatches = hasShades ? product.shades!.slice(0, 4) : [];
  const extraSwatchesCount =
    hasShades && product.shades!.length > 4 ? product.shades!.length - 4 : 0;

  return (
    <div
      onClick={() => openProductHandler(product)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          openProductHandler(product);
        }
      }}
      tabIndex={0}
      role="article"
      aria-label={`Ver detalles de ${product.name}`}
      className="relative group h-full flex flex-col bg-white rounded-2xl border border-[#E8BFCB]/45 hover:border-[#B9788B]/65 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-[0_10px_24px_-10px_rgba(56,42,48,0.12)] overflow-hidden cursor-pointer select-none focus:outline-none focus:ring-2 focus:ring-[#B9788B]/40"
    >
      {/* Prominent Uniform Square Product Photo */}
      <div className="relative aspect-square w-full overflow-hidden bg-[#FAF3F5]">
        <BeautyImage
          src={activeImageUrl}
          alt={selectedShade ? `${product.name} - ${selectedShade.name}` : product.name}
          category={product.category}
          className="w-full h-full object-cover object-center group-hover:scale-[1.03] transition-transform duration-300"
        />

        {/* Signature Dulzara rose "Descuento" badge with ✦ star */}
        {hasDiscount && (
          <div className="absolute top-2 left-2 sm:top-2.5 sm:left-2.5 z-10 inline-flex items-center justify-center gap-1 sm:gap-1.5 h-[24px] sm:h-[26px] px-2.5 sm:px-3 rounded-full bg-[#B9788B] text-[#FFFDF9] border border-white/35 shadow-[0_4px_12px_-3px_rgba(185,120,139,0.55)] backdrop-blur-xs">
            <span aria-hidden="true" className="font-serif text-[10px] sm:text-[11px] leading-none shrink-0">
              ✦
            </span>
            <span className="font-sans text-[10.5px] sm:text-[11px] font-semibold tracking-[0.02em] leading-none">
              Descuento
            </span>
          </div>
        )}

        {/* Out of stock overlay */}
        {isOutOfStock && (
          <div className="absolute inset-0 bg-white/75 backdrop-blur-[2px] z-10 flex items-center justify-center px-3 text-center">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#382A30] bg-[#FFFDF9] px-3 py-1.5 rounded-full border border-[#E8BFCB]">
              Agotado
            </span>
          </div>
        )}

        {/* Vertical Swatches Palette on the Left Edge of the Image */}
        {hasShades && !isOutOfStock && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="absolute bottom-2 left-2 sm:bottom-2.5 sm:left-2.5 z-10 bg-white/92 backdrop-blur-md border border-[#E8BFCB]/80 shadow-xs rounded-full py-1.5 px-1 flex flex-col items-center gap-1"
          >
            {visibleSwatches.map((shade) => (
              <div
                key={shade.id}
                onMouseEnter={() => setHoveredShade(shade)}
                onMouseLeave={() => setHoveredShade(null)}
                className="flex items-center justify-center"
              >
                <SwatchCircle
                  colorHex={shade.colorHex}
                  finish={shade.finish}
                  name={shade.name}
                  stock={shade.stock}
                  isAvailable={isCatalogShadeAvailable(product, shade)}
                  size="sm"
                  isSelected={selectedShade?.id === shade.id}
                  onClick={(e) => handleSelectShadeOnCard(e, shade)}
                />
              </div>
            ))}
            {extraSwatchesCount > 0 && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setShowQuickSelect(true);
                }}
                title={`Ver ${extraSwatchesCount} ${variantLabel.toLowerCase()}s más`}
                className="text-[9px] font-bold text-[#B9788B] hover:text-[#382A30] pt-0.5 leading-none cursor-pointer"
              >
                +{extraSwatchesCount}
              </button>
            )}
          </div>
        )}

        {/* Quick View Button overlay on desktop hover (Bottom-Right) */}
        <button
          onClick={(e) => {
            e.stopPropagation();
            onQuickView(product);
          }}
          className="hidden sm:flex absolute bottom-2.5 right-2.5 z-10 p-2 rounded-full bg-white/95 text-[#382A30] shadow-sm hover:text-[#B9788B] hover:bg-white transition-all opacity-0 group-hover:opacity-100 translate-y-1 group-hover:translate-y-0 items-center justify-center"
          aria-label="Ver detalles"
          title="Ver detalles rápidos"
        >
          <Eye className="w-4 h-4" />
        </button>
      </div>

      {/* Card Body — Uniform height, concise 2-line description, prominent aligned price & CTA */}
      <div className="relative p-2.5 sm:p-3.5 flex flex-col flex-1">
        <div className="space-y-1 flex-1">
          {/* Quiet unboxed Brand / Category metadata */}
          <div className="flex items-center gap-1 text-[9.5px] sm:text-[10px] uppercase tracking-[0.06em] text-[#B9788B] font-semibold min-w-0">
            {brandName && (
              <>
                <span className="text-[#382A30]/80 truncate max-w-[46%]">{brandName}</span>
                <span aria-hidden="true" className="text-[#D4A5B3] shrink-0">·</span>
              </>
            )}
            <span className="truncate">{product.category}</span>
          </div>

          {/* Legible Product Name */}
          <h3 className="text-[13px] sm:text-[14px] font-serif-brand font-semibold text-[#382A30] group-hover:text-[#B9788B] transition-colors line-clamp-2 leading-[1.25]">
            <a
              href={`/productos/${getProductSlug(product)}`}
              onClick={(e) => {
                if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
                  e.stopPropagation();
                  return;
                }
                e.preventDefault();
                e.stopPropagation();
                openProductHandler(product);
              }}
              className="focus:outline-none"
            >
              {product.name}
            </a>
          </h3>

          {/* Concise Catalog Description (strictly max 2 lines) */}
          {product.shortDescription && (
            <p className="text-[11px] sm:text-[11.5px] text-[#382A30]/68 line-clamp-2 font-sans leading-[1.38]">
              {product.shortDescription}
            </p>
          )}

          {/* Discreet single-line active shade selector trigger (no bulky duplicate swatch row) */}
          {hasShades && displayShade && (
            <div className="pt-0.5">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setShowQuickSelect((prev) => !prev);
                }}
                className="max-w-full inline-flex items-center gap-1.5 text-left text-[10.5px] text-[#5C4852] hover:text-[#B9788B] transition-colors cursor-pointer"
                title="Toca para elegir o cambiar de tono"
              >
                <span
                  className="w-2 h-2 rounded-full shrink-0 ring-1 ring-black/15"
                  style={{ backgroundColor: displayShade.colorHex }}
                />
                <span className="truncate font-medium">
                  {displayShade.name.replace(/^0\d\s+/, '')}
                </span>
              </button>
            </div>
          )}
        </div>

        {/* Floating Quick-Select Box inside the card when customer taps shade or bag */}
        {showQuickSelect && hasShades && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="absolute inset-x-1.5 sm:inset-x-2 bottom-2 z-20 bg-[#FFFDF9]/98 backdrop-blur-md rounded-2xl border border-[#E8BFCB]/85 shadow-[0_10px_28px_-6px_rgba(56,42,48,0.18)] p-2.5 sm:p-3 space-y-2 animate-dulzara-pop"
          >
            <div className="flex items-center justify-between gap-1 border-b border-[#F7E5E9] pb-1.5 px-0.5">
              <span className="font-sans text-[11px] font-semibold text-[#382A30] leading-tight">
                Elige tu {variantLabel.toLowerCase()}
              </span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setShowQuickSelect(false);
                }}
                aria-label="Cerrar selector rápido"
                className="p-1 text-[#382A30]/45 hover:text-[#382A30] rounded-full hover:bg-[#F7E5E9]/70 transition-colors shrink-0 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-1 max-h-48 overflow-y-auto pr-0.5">
              {product.shades!.map((shade) => {
                const shadeOut = !isCatalogShadeAvailable(product, shade);
                const isCurrent = selectedShade?.id === shade.id;
                return (
                  <button
                    key={shade.id}
                    type="button"
                    disabled={shadeOut}
                    onClick={(e) => handleQuickSelectPick(e, shade)}
                    className={`w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-xl text-left border transition-all ${
                      shadeOut
                        ? 'bg-slate-50/70 border-transparent opacity-45 cursor-not-allowed'
                        : isCurrent
                        ? 'bg-[#F7E5E9]/65 border-[#B9788B]/50 cursor-pointer'
                        : 'bg-transparent hover:bg-[#F7E5E9]/45 border-transparent hover:border-[#E8BFCB]/60 active:scale-98 cursor-pointer'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      <SwatchCircle
                        colorHex={shade.colorHex}
                        finish={shade.finish}
                        name={shade.name}
                        stock={shade.stock}
                        isAvailable={!shadeOut}
                        size="sm"
                      />
                      <div className="min-w-0 flex-1 leading-tight font-sans">
                        <span className="text-[10.5px] sm:text-[11px] font-semibold text-[#382A30] block truncate">
                          {shade.name.replace(/^0\d\s+/, '')}
                        </span>
                        {shade.hint && (
                          <span className="text-[9.5px] sm:text-[10px] text-[#382A30]/70 block mt-0.5 truncate">
                            {shade.hint}
                          </span>
                        )}
                      </div>
                    </div>
                    <span className="text-[10px] font-medium text-[#B9788B] shrink-0">
                      {shadeOut ? 'Agotado' : isCurrent ? 'Elegido' : 'Elegir'}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Consistently Aligned Pricing & Purchase Button */}
        <div className="pt-2.5 mt-2.5 border-t border-[#F4E4E9] flex items-center justify-between gap-2">
          <div className="flex flex-col justify-center min-w-0">
            {hasDiscount && (
              <span className="text-[11px] sm:text-[11.5px] text-[#382A30]/45 line-through tabular-nums leading-none mb-1">
                {formatCOP(product.originalPrice!)}
              </span>
            )}
            <span className="text-[15.5px] sm:text-[16.5px] font-bold tracking-[-0.01em] text-[#382A30] tabular-nums leading-none">
              {formatCOP(product.price)}
            </span>
          </div>

          <div className="relative shrink-0">
            {isJustAdded && (
              <>
                <span
                  aria-hidden="true"
                  className="absolute -top-2.5 -right-1 text-xs text-[#B9788B] pointer-events-none select-none animate-bounce font-serif z-10"
                >
                  ✦
                </span>
                <span
                  aria-hidden="true"
                  className="absolute -top-2 -left-1.5 text-[10px] text-[#B9788B]/80 pointer-events-none select-none animate-pulse font-serif z-10"
                >
                  ✦
                </span>
              </>
            )}

            <button
              onClick={handleAddClick}
              disabled={isOutOfStock}
              className={`relative rounded-full font-semibold transition-all duration-200 flex items-center justify-center gap-1 cursor-pointer ${
                selectedShade
                  ? 'px-2.5 py-2 text-[10px] sm:text-[10.5px] leading-none min-h-[36px]'
                  : 'w-9 h-9 text-xs shrink-0'
              } ${
                isOutOfStock
                  ? 'bg-slate-100 text-slate-400 cursor-not-allowed'
                  : isJustAdded
                  ? 'bg-[#B9788B] text-white scale-105 ring-4 ring-[#E8BFCB] shadow-md'
                  : isItemInCart && !selectedShade
                  ? 'bg-[#E8BFCB] text-[#382A30] hover:bg-[#B9788B] hover:text-white active:scale-95 shadow-xs'
                  : 'bg-[#B9788B] text-white hover:bg-[#a6687a] active:scale-95 shadow-xs'
              }`}
              aria-label={
                selectedShade
                  ? `Agregar ${product.name} en ${selectedShade.name} a la bolsa`
                  : `Agregar ${product.name} a la bolsa`
              }
              title={
                isJustAdded
                  ? '¡Agregado!'
                  : selectedShade
                  ? `Agregar ${selectedShade.name} ✦`
                  : isItemInCart
                  ? 'En tu bolsa (agregar otra unidad)'
                  : 'Agregar a la bolsa'
              }
            >
              {isJustAdded ? (
                <>
                  <Check className="w-4 h-4 stroke-[2.5] shrink-0" />
                  {selectedShade && <span>¡Listo!</span>}
                </>
              ) : selectedShade ? (
                <span className="whitespace-nowrap">
                  + {selectedShade.name.replace(/^0\d\s+/, '').split(' ')[0]}
                </span>
              ) : isItemInCart ? (
                <Check className="w-4 h-4" />
              ) : (
                <ShoppingBag className="w-4 h-4" />
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
});
