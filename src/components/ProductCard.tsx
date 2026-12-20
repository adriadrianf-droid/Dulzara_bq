import React, { useState, useRef, useEffect } from 'react';
import { ShoppingBag, Eye, Check, X, Plus, ChevronDown } from 'lucide-react';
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
  onAddToCart: (
    product: Product,
    selectedShade?: SelectedShade
  ) => { addedQuantity: number; totalInCart: number; maxStock: number; hitLimit: boolean } | void;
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
  const [quickSelectIntent, setQuickSelectIntent] = useState<'select' | 'add'>('select');
  const [isJustAdded, setIsJustAdded] = useState(false);
  const [addedPulseKey, setAddedPulseKey] = useState(0);
  const [addedBurstCount, setAddedBurstCount] = useState(0);
  const [limitWinkKey, setLimitWinkKey] = useState(0);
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

  // Dynamic card image if hovered or chosen shade has its own imageUrl
  const activeImageUrl =
    (hoveredShade?.imageUrl?.trim() ? hoveredShade.imageUrl : null) ||
    (selectedShade?.imageUrl?.trim() ? selectedShade.imageUrl : null) ||
    product.imageUrl;

  const triggerAddedFeedback = (addedQty = 1) => {
    if (addedTimerRef.current !== null) {
      window.clearTimeout(addedTimerRef.current);
    }
    setAddedPulseKey((prev) => prev + 1);
    setAddedBurstCount((prev) => (isJustAdded ? prev + addedQty : addedQty));
    setIsJustAdded(true);
    addedTimerRef.current = window.setTimeout(() => {
      setIsJustAdded(false);
      setAddedBurstCount(0);
      addedTimerRef.current = null;
    }, 1600);
  };

  const handleQuickSelectPick = (
    e: React.MouseEvent,
    shade: ProductShade
  ) => {
    e.stopPropagation();
    if (!isCatalogShadeAvailable(product, shade)) return;
    setSelectedShade(shade);
    setHoveredShade(null);
    setShowQuickSelect(false);
    if (quickSelectIntent === 'add') {
      const result = onAddToCart(product, {
        id: shade.id,
        name: shade.name,
        colorHex: shade.colorHex,
        finish: shade.finish,
      });
      if (!result || !result.hitLimit) {
        triggerAddedFeedback(result ? result.addedQuantity : 1);
      } else {
        setLimitWinkKey((prev) => prev + 1);
      }
    }
  };

  const handleAddClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isOutOfStock) return;

    if (hasShades) {
      if (!selectedShade) {
        setQuickSelectIntent('add');
        setShowQuickSelect(true);
        return;
      }
      if (!isCatalogShadeAvailable(product, selectedShade)) {
        setQuickSelectIntent('add');
        setShowQuickSelect(true);
        return;
      }
      const result = onAddToCart(product, {
        id: selectedShade.id,
        name: selectedShade.name,
        colorHex: selectedShade.colorHex,
        finish: selectedShade.finish,
      });
      if (!result || !result.hitLimit) {
        triggerAddedFeedback(result ? result.addedQuantity : 1);
      } else {
        setLimitWinkKey((prev) => prev + 1);
      }
      return;
    }

    const result = onAddToCart(product);
    if (!result || !result.hitLimit) {
      triggerAddedFeedback(result ? result.addedQuantity : 1);
    } else {
      setLimitWinkKey((prev) => prev + 1);
    }
  };

  const hasDiscount =
    Boolean(product.originalPrice) && product.originalPrice! > product.price;

  const activeDisplayShade = hoveredShade || selectedShade;
  const previewSwatches = hasShades
    ? product.shades!
        .filter((s) => isCatalogShadeAvailable(product, s))
        .slice(0, 3)
    : [];
  const ribbonSwatches =
    previewSwatches.length > 0
      ? previewSwatches
      : hasShades
      ? product.shades!.slice(0, 3)
      : [];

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
      className="relative group h-full flex flex-col bg-[#FFFDFB] rounded-2xl border border-[#DEC0CA]/45 hover:border-[#A84B68]/65 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md overflow-hidden cursor-pointer select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-[#8F3B56]"
    >
      {/* Prominent Uniform Square Product Photo */}
      <div className="relative aspect-square w-full overflow-hidden bg-[#FBF5F7]">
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
          aria-label={`Ver ${product.name}`}
          className="block w-full h-full focus:outline-none"
        >
          <BeautyImage
            src={activeImageUrl}
            alt={selectedShade ? `${product.name} - ${selectedShade.name}` : product.name}
            category={product.category}
            sizePreset="card"
            className="w-full h-full"
            imgClassName="object-center transition-transform duration-400 ease-out group-hover:scale-[1.04]"
          />
        </a>

        {/* Refined Signature Dulzara "✦ Descuento" Satin Enamel Pill */}
        {hasDiscount && (
          <div
            aria-label="Producto en descuento"
            className="absolute top-2 left-2 sm:top-2.5 sm:left-2.5 z-10 overflow-hidden inline-flex items-center justify-center gap-1.5 h-[25px] sm:h-[27px] px-2.5 sm:px-3 rounded-full bg-gradient-to-r from-[#B85E7A] via-[#A64A67] to-[#913D58] text-[#FFFDFB] border border-[#FFFDFB]/50 ring-1 ring-[#592B40]/10 shadow-[0_6px_14px_-4px_rgba(89,43,64,0.28),inset_0_1px_0_rgba(255,253,251,0.38)] backdrop-blur-xs transition-all duration-300 group-hover:-translate-y-[1px] group-hover:shadow-[0_8px_18px_-4px_rgba(89,43,64,0.34),inset_0_1px_0_rgba(255,253,251,0.45)]"
          >
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 left-0 w-1/2 -translate-x-[160%] skew-x-[-20deg] group-hover:translate-x-[290%] transition-transform duration-700 ease-out bg-gradient-to-r from-transparent via-white/30 to-transparent"
            />
            <span
              aria-hidden="true"
              className="relative font-serif text-[10px] sm:text-[10.5px] text-[#F7DFE7] leading-none shrink-0"
            >
              ✦
            </span>
            <span className="relative font-sans text-[10.5px] sm:text-[11px] font-semibold tracking-[0.03em] leading-none drop-shadow-[0_1px_1px_rgba(89,43,64,0.18)]">
              Descuento
            </span>
          </div>
        )}

        {/* Out of stock overlay */}
        {isOutOfStock && (
          <div className="absolute inset-0 bg-[#FFFDFB]/80 backdrop-blur-[2px] z-10 flex items-center justify-center px-3 text-center">
            <span className="inline-flex items-center justify-center text-[11px] font-semibold uppercase tracking-wider leading-none text-[#A6203F] bg-[#FDF0F3] px-3 py-1.5 rounded-full border border-[#DEC0CA]/60">
              Agotado
            </span>
          </div>
        )}

        {/* Quick View Button overlay on desktop hover (Bottom-Right) */}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onQuickView(product);
          }}
          className="hidden sm:flex absolute bottom-2.5 right-2.5 z-10 p-2 rounded-full bg-[#FFFDFB]/95 text-[#592B40] border border-[#DEC0CA]/45 shadow-sm hover:text-[#A84B68] hover:bg-[#F7ECEF] transition-all opacity-0 group-hover:opacity-100 translate-y-1 group-hover:translate-y-0 items-center justify-center cursor-pointer"
          aria-label="Ver detalles"
          title="Ver detalles rápidos"
        >
          <Eye className="w-4 h-4" />
        </button>
      </div>

      {/* Card Body — Compact, balanced height + bottom-anchored shade selector & aligned price */}
      <div className="relative p-2.5 sm:p-3 flex flex-col flex-1">
        <div className="flex-1 flex flex-col gap-0.5">
          {/* Refined full-width Brand signature */}
          {brandName && (
            <div className="flex items-center gap-1.5 min-w-0 mb-0.5">
              <span
                aria-hidden="true"
                className="w-2.5 group-hover:w-4 h-[1.5px] rounded-full bg-gradient-to-r from-[#A84B68] to-[#E6C1CC] transition-all duration-300 shrink-0"
              />
              <span className="text-[10px] sm:text-[10.5px] font-sans font-bold uppercase tracking-[0.11em] text-[#A84B68] group-hover:text-[#8F3B56] transition-colors leading-tight truncate">
                {brandName}
              </span>
            </div>
          )}

          {/* Legible Product Name */}
          <h3 className="text-[13px] sm:text-[13.5px] font-serif-brand font-semibold text-[#592B40] group-hover:text-[#A84B68] transition-colors line-clamp-2 leading-[1.24]">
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

          {/* Balanced Catalog Description */}
          {product.shortDescription && (
            <p
              className={`text-[11px] sm:text-[11.5px] text-[#7A4E63] font-sans leading-[1.35] mt-0.5 ${
                hasShades && !isOutOfStock ? 'line-clamp-2' : 'line-clamp-3'
              }`}
            >
              {product.shortDescription}
            </p>
          )}
        </div>

        {/* Floating Quick-Select Box inside the card when customer taps shade or bag */}
        {showQuickSelect && hasShades && (
          <div
            onClick={(e) => e.stopPropagation()}
            onMouseLeave={() => setHoveredShade(null)}
            className="absolute inset-x-1.5 sm:inset-x-2 bottom-2 z-40 bg-[#FFFDFB] rounded-2xl border border-[#DEC0CA]/65 shadow-xl p-2.5 sm:p-3 space-y-2 animate-dulzara-pop"
          >
            <div className="flex items-center justify-between gap-1 border-b border-[#DEC0CA]/35 pb-1.5 px-0.5">
              <span className="font-sans text-[11px] font-semibold text-[#592B40] leading-tight">
                Elige tu {variantLabel.toLowerCase()}
              </span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setHoveredShade(null);
                  setShowQuickSelect(false);
                }}
                aria-label="Cerrar selector rápido"
                className="p-1 text-[#7A4E63] hover:text-[#592B40] rounded-full hover:bg-[#F7ECEF] transition-colors shrink-0 cursor-pointer"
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
                    onMouseEnter={() => {
                      if (!shadeOut) setHoveredShade(shade);
                    }}
                    onClick={(e) => handleQuickSelectPick(e, shade)}
                    className={`w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-xl text-left border transition-all ${
                      shadeOut
                        ? 'bg-[#FDF0F3]/75 border-transparent opacity-60 cursor-not-allowed'
                        : isCurrent
                        ? 'bg-[#F7ECEF] border-[#A84B68]/65 cursor-pointer'
                        : 'bg-transparent hover:bg-[#F7ECEF]/70 border-transparent hover:border-[#DEC0CA]/55 active:scale-98 cursor-pointer'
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
                        <span className="text-[10.5px] sm:text-[11px] font-semibold text-[#592B40] block truncate">
                          {shade.name.replace(/^0\d\s+/, '')}
                        </span>
                        {shade.hint && (
                          <span className="text-[9.5px] sm:text-[10px] text-[#7A4E63] block mt-0.5 truncate">
                            {shade.hint}
                          </span>
                        )}
                      </div>
                    </div>
                    <span
                      className={`text-[10px] font-semibold shrink-0 ${
                        shadeOut ? 'text-[#A6203F]' : 'text-[#A84B68]'
                      }`}
                    >
                      {shadeOut
                        ? 'Agotado'
                        : isCurrent
                        ? 'Elegido'
                        : quickSelectIntent === 'add'
                        ? 'Agregar'
                        : 'Elegir'}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Bottom-Anchored Zone: Uniformly aligned Shade Selector + Price & Add Jewel */}
        <div className="mt-auto pt-2 space-y-2">
          {hasShades && !isOutOfStock && (
            <div onClick={(e) => e.stopPropagation()}>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setQuickSelectIntent('select');
                  setShowQuickSelect((prev) => !prev);
                }}
                className={`group/shade relative w-full flex items-center justify-between gap-1.5 pl-2 pr-1.5 py-1.5 rounded-full border transition-all duration-250 cursor-pointer hover:-translate-y-[0.5px] active:translate-y-0 active:scale-[0.985] ${
                  activeDisplayShade
                    ? 'bg-[#F7ECEF] border-[#A84B68]/65 shadow-xs'
                    : 'bg-[#FBF5F7] hover:bg-[#F7ECEF] border-[#DEC0CA]/55 hover:border-[#A84B68] shadow-xs'
                }`}
                title={`Toca para elegir ${variantLabel.toLowerCase()}`}
              >
                <span className="flex items-center gap-1.5 min-w-0 flex-1">
                  {activeDisplayShade ? (
                    <>
                      <SwatchCircle
                        colorHex={activeDisplayShade.colorHex}
                        finish={activeDisplayShade.finish}
                        name={activeDisplayShade.name}
                        stock={activeDisplayShade.stock}
                        isAvailable={isCatalogShadeAvailable(product, activeDisplayShade)}
                        size="xs"
                        className="ring-[1.5px] ring-[#FFFDFB] shadow-2xs transition-transform duration-250 group-hover/shade:scale-105 shrink-0"
                      />
                      <span className="flex-1 min-w-0 text-center truncate font-sans text-[10.5px] sm:text-[11px] font-semibold text-[#592B40] tracking-[-0.01em] leading-[1.35]">
                        {activeDisplayShade.name.replace(/^0\d\s+/, '')}
                      </span>
                      {selectedShade && !hoveredShade && (
                        <span
                          aria-hidden="true"
                          className="font-serif text-[9.5px] leading-none text-[#A84B68] shrink-0"
                        >
                          ✦
                        </span>
                      )}
                    </>
                  ) : (
                    <>
                      {/* True-to-finish swatch bouquet that gently fans open on hover */}
                      <span
                        aria-hidden="true"
                        className="relative isolate flex items-center -space-x-1.5 group-hover/shade:space-x-0.5 transition-all duration-300 shrink-0 pl-0.5"
                      >
                        {ribbonSwatches.map((shade, idx) => (
                          <SwatchCircle
                            key={shade.id}
                            colorHex={shade.colorHex}
                            finish={shade.finish}
                            name={shade.name}
                            stock={shade.stock}
                            isAvailable={isCatalogShadeAvailable(product, shade)}
                            size="xs"
                            className={`relative ring-[1.5px] ring-[#FFFDFB] ${
                              idx === 0 ? 'z-[3]' : idx === 1 ? 'z-[2]' : 'z-[1]'
                            }`}
                          />
                        ))}
                      </span>

                      <span className="flex-1 min-w-0 text-center truncate font-sans text-[10.5px] sm:text-[11px] font-semibold text-[#592B40] group-hover/shade:text-[#A84B68] tracking-[-0.01em] leading-[1.35] transition-colors">
                        Elegir {variantLabel.toLowerCase()}
                      </span>
                    </>
                  )}
                </span>

                {/* Sculpted raspberry chevron circle */}
                <span
                  aria-hidden="true"
                  className={`w-[18px] h-[18px] rounded-full inline-flex items-center justify-center shrink-0 transition-all duration-200 ${
                    showQuickSelect
                      ? 'bg-[#A84B68] text-white'
                      : 'bg-[#FFFDFB] text-[#A84B68] ring-1 ring-[#DEC0CA]/65 group-hover/shade:bg-[#A84B68] group-hover/shade:text-white group-hover/shade:ring-[#A84B68]'
                  }`}
                >
                  <ChevronDown
                    className={`w-2.5 h-2.5 stroke-[2.5] transition-transform duration-200 ${
                      showQuickSelect ? 'rotate-180' : 'group-hover/shade:translate-y-[0.5px]'
                    }`}
                  />
                </span>
              </button>
            </div>
          )}

          {/* Consistently Aligned Pricing & Sculpted Creative Add-to-Bag Jewel Button */}
          <div className="pt-2 border-t border-[#DEC0CA]/35 flex items-center justify-between gap-2">
          <div className="flex flex-col justify-center min-w-0">
            {hasDiscount && (
              <span className="text-[11px] sm:text-[11.5px] text-[#7A4E63]/75 line-through decoration-[#A84B68]/45 tabular-nums leading-none mb-1">
                {formatCOP(product.originalPrice!)}
              </span>
            )}
            <span
              className={`text-[15.5px] sm:text-[16.5px] tracking-[-0.01em] tabular-nums leading-none ${
                hasDiscount ? 'font-extrabold text-[#7E1736]' : 'font-bold text-[#592B40]'
              }`}
            >
              {formatCOP(product.price)}
            </span>
          </div>

          <div
            key={limitWinkKey > 0 ? `wink-${limitWinkKey}` : undefined}
            className={`relative shrink-0 ${limitWinkKey > 0 ? 'animate-dulzara-wink' : ''}`}
          >
            {/* Subtle expanding watercolor ring on every consecutive add */}
            {isJustAdded && addedPulseKey > 0 && (
              <span
                key={`ring-${addedPulseKey}`}
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 rounded-full border-2 border-[#E6C1CC] animate-dulzara-jewel-ripple"
              />
            )}

            {isJustAdded && (
              <>
                {addedBurstCount < 2 && (
                  <span
                    key={`sp1-${addedPulseKey}`}
                    aria-hidden="true"
                    className="absolute -top-2.5 -right-1 text-xs text-[#A84B68] pointer-events-none select-none font-serif z-20 animate-dulzara-count-pop"
                  >
                    ✦
                  </span>
                )}
                <span
                  key={`sp2-${addedPulseKey}`}
                  aria-hidden="true"
                  className="absolute -top-2 -left-1.5 text-[10px] text-[#A84B68]/80 pointer-events-none select-none font-serif z-20 animate-dulzara-count-pop"
                >
                  ✦
                </span>
              </>
            )}

            <button
              type="button"
              onClick={handleAddClick}
              disabled={isOutOfStock}
              className={`group/add relative w-10 h-10 rounded-full transition-all duration-200 flex items-center justify-center cursor-pointer ${
                isOutOfStock
                  ? 'bg-[#FDF0F3] text-[#A6203F]/45 border border-[#DEC0CA]/45 cursor-not-allowed'
                  : isJustAdded
                  ? 'bg-[#8F3B56] text-white scale-105 ring-4 ring-[#E6C1CC]/80 shadow-md active:scale-95'
                  : isItemInCart && !selectedShade
                  ? 'bg-[#F7ECEF] text-[#A84B68] border border-[#DEC0CA]/70 hover:bg-[#A84B68] hover:text-white hover:border-[#A84B68] active:scale-95 shadow-xs'
                  : 'btn-dulzara-primary group-hover:ring-4 group-hover:ring-[#F7ECEF] hover:-translate-y-0.5 active:translate-y-0 active:scale-95'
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
                  ? `Agregar ${selectedShade.name} a la bolsa ✦`
                  : isItemInCart
                  ? 'En tu bolsa (toca para agregar otra unidad)'
                  : 'Agregar a la bolsa'
              }
            >
              {/* Subtle inner satin glow on hover */}
              {!isOutOfStock && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 rounded-full overflow-hidden"
                >
                  <span className="absolute inset-y-0 left-0 w-1/2 -translate-x-[150%] skew-x-[-20deg] group-hover/add:translate-x-[280%] transition-transform duration-600 ease-out bg-gradient-to-r from-transparent via-white/35 to-transparent" />
                </span>
              )}

              {isJustAdded ? (
                <Check
                  key={`check-${addedPulseKey}`}
                  className="relative w-[18px] h-[18px] stroke-[2.6] animate-dulzara-check-pop"
                />
              ) : (
                <ShoppingBag className="relative w-[17px] h-[17px] stroke-[2] transition-transform duration-200 group-hover/add:-translate-y-[1px]" />
              )}

              {/* Petite floating +2/+3 counter badge on consecutive adds */}
              {isJustAdded && addedBurstCount >= 2 && (
                <span
                  key={`burst-${addedPulseKey}`}
                  aria-hidden="true"
                  className="absolute -top-1.5 -right-1.5 min-w-[20px] h-[20px] px-1 rounded-full bg-[#FFFDFB] text-[#A84B68] border border-[#DEC0CA]/70 text-[10px] font-bold tabular-nums leading-none flex items-center justify-center shadow-xs z-20 animate-dulzara-count-pop"
                >
                  +{addedBurstCount}
                </span>
              )}

              {/* Floating porcelain '+' / chosen shade / check corner medallion */}
              {!isOutOfStock && !isJustAdded && (
                <span
                  aria-hidden="true"
                  className={`absolute -top-1 -right-1 w-[18px] h-[18px] rounded-full flex items-center justify-center shadow-xs transition-transform duration-250 ${
                    selectedShade
                      ? 'border-2 border-[#FFFDFB] ring-1 ring-[#A84B68]/45 group-hover/add:scale-110'
                      : isItemInCart
                      ? 'bg-[#A84B68] text-white border border-[#FFFDFB]'
                      : 'bg-[#FFFDFB] text-[#A84B68] border border-[#DEC0CA]/70 group-hover/add:scale-110'
                  }`}
                  style={selectedShade ? { backgroundColor: selectedShade.colorHex } : undefined}
                >
                  {selectedShade ? (
                    <Plus className="w-2.5 h-2.5 text-white drop-shadow-[0_1px_1px_rgba(89,43,64,0.5)] stroke-[3]" />
                  ) : isItemInCart ? (
                    <Check className="w-2.5 h-2.5 stroke-[3]" />
                  ) : (
                    <Plus className="w-2.5 h-2.5 stroke-[3] transition-transform duration-300 group-hover/add:rotate-90" />
                  )}
                </span>
              )}
            </button>
          </div>
          </div>
        </div>
      </div>
    </div>
  );
});
