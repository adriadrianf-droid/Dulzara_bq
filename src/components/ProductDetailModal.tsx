import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  X,
  ShoppingBag,
  Check,
  ShieldCheck,
  Truck,
  Sparkles,
  MessageCircle,
  Share2,
} from 'lucide-react';
import { Product, Brand, ProductShade, SelectedShade } from '../types/store';
import { formatCOP, createWhatsAppUrl, getVariantLabel } from '../utils/formatters';
import { getProductSlug, getBrandSlug, CANONICAL_ORIGIN } from '../utils/seo';
import {
  isCatalogShadeAvailable,
  getMaxOrderQuantity,
} from '../utils/availability';
import { CLUB_DULZARA_URL } from '../utils/seoAeoContent';
import {
  trackClubDulzaraClick,
  trackWhatsappAdviceClick,
} from '../utils/analyticsEvents';
import { SwatchCircle } from './SwatchCircle';
import { ProductGallery, buildProductGallerySlides } from './ProductGallery';

interface ProductDetailModalProps {
  product: Product | null;
  brand?: Brand | null;
  onNavigateBrand?: (brand: Brand) => void;
  onOpenFullPage?: (product: Product) => void;
  onClose: () => void;
  onAddToCart: (
    product: Product,
    quantity: number,
    selectedShade?: SelectedShade
  ) => { addedQuantity: number; totalInCart: number; maxStock: number; hitLimit: boolean } | void;
  whatsappNumber: string;
}

export const ProductDetailModal: React.FC<ProductDetailModalProps> = ({
  product,
  brand,
  onNavigateBrand,
  onOpenFullPage,
  onClose,
  onAddToCart,
  whatsappNumber,
}) => {
  const [quantity, setQuantity] = useState(1);
  const [justAdded, setJustAdded] = useState(false);
  const [addedBurstKey, setAddedBurstKey] = useState(0);
  const [addedBurstTaps, setAddedBurstTaps] = useState(0);
  const [addedBurstUnits, setAddedBurstUnits] = useState(0);
  const [stockLimitFeedback, setStockLimitFeedback] = useState<{
    maxStock: number;
    message: string;
    buttonLabel: string;
  } | null>(null);
  const [linkCopied, setLinkCopied] = useState(false);
  const [selectedShade, setSelectedShade] = useState<ProductShade | null>(null);
  const [activePhotoIndex, setActivePhotoIndex] = useState(0);
  const lastProductIdRef = useRef<string | null>(null);
  const addedTimerRef = useRef<number | null>(null);
  const resetBurstTimerRef = useRef<number | null>(null);
  const stockNoticeTimerRef = useRef<number | null>(null);
  const copiedTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!product) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [product, onClose]);

  useEffect(() => {
    return () => {
      if (addedTimerRef.current !== null) {
        window.clearTimeout(addedTimerRef.current);
      }
      if (resetBurstTimerRef.current !== null) {
        window.clearTimeout(resetBurstTimerRef.current);
      }
      if (stockNoticeTimerRef.current !== null) {
        window.clearTimeout(stockNoticeTimerRef.current);
      }
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!product) {
      lastProductIdRef.current = null;
      return;
    }

    const isNewProduct = lastProductIdRef.current !== product.id;
    lastProductIdRef.current = product.id;

    if (isNewProduct) {
      setQuantity(1);
      setJustAdded(false);
      setAddedBurstTaps(0);
      setAddedBurstUnits(0);
      setStockLimitFeedback(null);
      setLinkCopied(false);
      setActivePhotoIndex(0);
    }

    if (product.shades && product.shades.length > 0) {
      setSelectedShade((prev) => {
        if (!isNewProduct && prev) {
          const updatedSameShade = product.shades!.find((s) => s.id === prev.id);
          if (updatedSameShade) return updatedSameShade;
        }
        return (
          product.shades!.find((s) => isCatalogShadeAvailable(product, s)) ||
          product.shades![0]
        );
      });
    } else {
      setSelectedShade(null);
    }
  }, [product]);

  // Build deduplicated gallery slides including main photo, extra gallery photos, and ALL shade photos
  const gallerySlides = useMemo(
    () => (product ? buildProductGallerySlides(product) : []),
    [product]
  );

  if (!product) return null;

  const productSlug = getProductSlug(product);
  const productDirectUrl = `${CANONICAL_ORIGIN}/productos/${productSlug}`;

  const hasShades = Array.isArray(product.shades) && product.shades.length > 0;
  const variantLabel = getVariantLabel(product.variantType);
  const availableStock = getMaxOrderQuantity(
    product,
    hasShades ? selectedShade || undefined : undefined
  );
  const isOutOfStock = availableStock <= 0;
  const hasDiscount = Boolean(product.originalPrice) && product.originalPrice! > product.price;

  const handleSelectShade = (
    shade: ProductShade,
    options?: { syncGallery?: boolean }
  ) => {
    setSelectedShade(shade);
    setStockLimitFeedback(null);
    if (options?.syncGallery !== false && shade.imageUrl?.trim()) {
      const trimmed = shade.imageUrl.trim();
      const idx = gallerySlides.findIndex(
        (slide) =>
          slide.matchingShades.some((s) => s.id === shade.id) ||
          slide.url === trimmed
      );
      if (idx >= 0) {
        setActivePhotoIndex(idx);
      }
    }
    const shadeMax = getMaxOrderQuantity(product, shade);
    if (shadeMax > 0 && quantity > shadeMax) {
      setQuantity(shadeMax);
    } else if (shadeMax > 0 && quantity < 1) {
      setQuantity(1);
    }
  };

  const handleAdd = () => {
    if (isOutOfStock) return;
    const shadePayload: SelectedShade | undefined =
      hasShades && selectedShade
        ? {
            id: selectedShade.id,
            name: selectedShade.name,
            colorHex: selectedShade.colorHex,
            finish: selectedShade.finish,
          }
        : undefined;

    const result = onAddToCart(product, quantity, shadePayload);
    if (addedTimerRef.current !== null) {
      window.clearTimeout(addedTimerRef.current);
    }
    if (resetBurstTimerRef.current !== null) {
      window.clearTimeout(resetBurstTimerRef.current);
    }
    if (stockNoticeTimerRef.current !== null) {
      window.clearTimeout(stockNoticeTimerRef.current);
    }

    setAddedBurstKey((prev) => prev + 1);

    if (result && result.hitLimit) {
      const maxS = result.maxStock;
      setStockLimitFeedback({
        maxStock: maxS,
        buttonLabel: maxS === 1 ? '¡Tienes la última!' : '¡Son todas tuyas!',
        message:
          maxS === 1
            ? '¡Qué buen ojo! Ya te llevaste la última joyita disponible en tu bolsa — nadie te la gana.'
            : `¡Te robaste el show! Ya tienes las ${maxS} unidades disponibles en tu bolsa — no quedó ni una más.`,
      });
      setJustAdded(true);
      addedTimerRef.current = window.setTimeout(() => {
        setJustAdded(false);
        addedTimerRef.current = null;
        resetBurstTimerRef.current = window.setTimeout(() => {
          setAddedBurstTaps(0);
          setAddedBurstUnits(0);
          resetBurstTimerRef.current = null;
        }, 520);
      }, 2400);
      stockNoticeTimerRef.current = window.setTimeout(() => {
        setStockLimitFeedback(null);
        stockNoticeTimerRef.current = null;
      }, 3600);
      return;
    }

    const actuallyAdded = result ? result.addedQuantity : quantity;
    const wasPartialLimit = Boolean(result && result.addedQuantity < quantity);

    if (wasPartialLimit && result) {
      setStockLimitFeedback({
        maxStock: result.maxStock,
        buttonLabel: result.maxStock === 1 ? '¡Tienes la última!' : '¡Son todas tuyas!',
        message:
          result.addedQuantity === 1
            ? '¡Justo a tiempo! Te guardamos la última unidad que nos quedaba — ya está todita en tu bolsa.'
            : `¡Justo a tiempo! Te guardamos las últimas ${result.addedQuantity} que quedaban (${result.totalInCart} en tu bolsa).`,
      });
      stockNoticeTimerRef.current = window.setTimeout(() => {
        setStockLimitFeedback(null);
        stockNoticeTimerRef.current = null;
      }, 3600);
    } else {
      setStockLimitFeedback(null);
    }

    setAddedBurstTaps((prev) => (justAdded ? prev + 1 : 1));
    setAddedBurstUnits((prev) => (justAdded ? prev + actuallyAdded : actuallyAdded));
    setJustAdded(true);

    addedTimerRef.current = window.setTimeout(() => {
      setJustAdded(false);
      addedTimerRef.current = null;
      resetBurstTimerRef.current = window.setTimeout(() => {
        setAddedBurstTaps(0);
        setAddedBurstUnits(0);
        resetBurstTimerRef.current = null;
      }, 520);
    }, 2000);
  };

  const handleShareProduct = async () => {
    const shareUrl =
      typeof window !== 'undefined' && window.location.origin
        ? `${window.location.origin}/productos/${productSlug}`
        : productDirectUrl;

    try {
      if (navigator.share) {
        await navigator.share({
          title: `${product.name} | Dulzara`,
          text: `Mira este producto en Dulzara: ${product.name} (${formatCOP(product.price)})`,
          url: shareUrl,
        });
        return;
      }
    } catch {
      // User cancelled native share or share failed; fall back to copying link
    }

    try {
      await navigator.clipboard.writeText(shareUrl);
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current);
      }
      setLinkCopied(true);
      copiedTimerRef.current = window.setTimeout(() => {
        setLinkCopied(false);
        copiedTimerRef.current = null;
      }, 2200);
    } catch {
      // Fallback ignored
    }
  };

  const estimatedDulzipuntos = Math.floor((product.price * quantity) / 1000);

  const handleDirectWhatsAppQuestion = () => {
    trackWhatsappAdviceClick({
      item_category: product.category,
      cart_value_cop: product.price * quantity,
      source_location: 'product_modal',
    });
    const shadeText =
      hasShades && selectedShade
        ? ` (${variantLabel}: ${selectedShade.name})`
        : '';
    const msg = `¡Hola, Dulzara! Me interesa el producto: *${product.name}*${shadeText} con precio de ${formatCOP(product.price)}.\nEnlace: ${productDirectUrl}\n¿Tienen disponibilidad y me pueden dar más información?`;
    window.open(createWhatsAppUrl(whatsappNumber, msg), '_blank', 'noopener,noreferrer');
  };

  const handleShadeAdvisoryWhatsApp = () => {
    trackWhatsappAdviceClick({
      item_category: product.category,
      cart_value_cop: product.price * quantity,
      source_location: 'product_modal_shade',
    });
    const msg = `¡Hola, Dulzara! Quiero comprar *${product.name}* (${productDirectUrl}) pero tengo dudas sobre cuál tono elegir, ¿me podrían asesorar?`;
    window.open(createWhatsAppUrl(whatsappNumber, msg), '_blank', 'noopener,noreferrer');
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Detalles de ${product.name}`}
      className="fixed inset-0 z-50 overflow-hidden bg-[#592B40]/45 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6 animate-in fade-in duration-200"
    >
      <div 
        className="fixed inset-0" 
        onClick={onClose} 
        aria-hidden="true" 
      />

      <div className="relative w-full max-w-4xl bg-[#FFFDFB] rounded-3xl shadow-2xl overflow-hidden border border-[#DEC0CA]/55 z-10 max-h-[90dvh] flex flex-col animate-dulzara-pop">
        
        {/* Top close & share bar */}
        <div className="flex items-center justify-between px-4 sm:px-6 py-3.5 sm:py-4 border-b border-[#DEC0CA]/40 bg-[#FFFDFB] shrink-0 gap-2">
          <div className="text-[11px] sm:text-xs uppercase tracking-[0.08em] text-[#A84B68] font-semibold min-w-0 flex items-center gap-1.5 truncate">
            <span className="truncate">
              {product.category}
              {product.subcategory ? ` › ${product.subcategory}` : ''}
            </span>
            <span aria-hidden="true" className="text-[#DEC0CA]">·</span>
            {brand ? (
              <a
                href={`/marcas/${getBrandSlug(brand)}`}
                onClick={(e) => {
                  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                  e.preventDefault();
                  if (onNavigateBrand) {
                    onNavigateBrand(brand);
                  }
                }}
                className="inline-flex items-center gap-1.5 text-[#592B40] hover:text-[#A84B68] transition-colors truncate"
              >
                <span className="truncate">{brand.name}</span>
              </a>
            ) : (
              <span className="truncate text-[#7A4E63]">Dulzara Original</span>
            )}
          </div>
          <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
            {onOpenFullPage && (
              <a
                href={`/productos/${productSlug}`}
                onClick={(e) => {
                  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                  e.preventDefault();
                  onClose();
                  onOpenFullPage(product);
                }}
                className="hidden sm:inline-flex items-center px-2.5 py-1 text-[11px] font-semibold text-[#A84B68] hover:text-[#8F3B56] hover:bg-[#F7ECEF] rounded-full transition-colors"
              >
                Ver página completa
              </a>
            )}
            <button
              type="button"
              onClick={handleShareProduct}
              aria-label="Compartir o copiar enlace directo de este producto"
              title="Compartir o copiar enlace directo de este producto"
              className="p-1.5 sm:px-2.5 sm:py-1 text-[11px] font-medium text-[#592B40] hover:text-[#A84B68] bg-transparent sm:bg-[#F7ECEF] hover:bg-[#F7ECEF] border border-transparent sm:border-[#DEC0CA]/55 rounded-full transition-colors flex items-center gap-1 sm:gap-1.5 cursor-pointer"
            >
              {linkCopied ? (
                <>
                  <Check className="w-4 h-4 sm:w-3.5 sm:h-3.5 text-[#215B44]" />
                  <span className="text-[#215B44] font-semibold text-[10px] sm:text-[11px]">
                    <span className="sm:hidden">¡Copiado!</span>
                    <span className="hidden sm:inline">¡Enlace copiado!</span>
                  </span>
                </>
              ) : (
                <>
                  <Share2 className="w-4 h-4 sm:w-3.5 sm:h-3.5 text-[#A84B68]" />
                  <span className="hidden sm:inline">Compartir</span>
                </>
              )}
            </button>
            <button
              onClick={onClose}
              aria-label="Cerrar ventana"
              className="p-1.5 text-[#7A4E63] hover:text-[#592B40] rounded-full hover:bg-[#F7ECEF] transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Modal Scrollable Content */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6 md:p-6 lg:p-8">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-5 sm:gap-6 md:gap-6 lg:gap-8 items-start">
            
            {/* Gallery Left Frame — All Shades + Live Shade Captions */}
            <div className="md:col-span-6">
              <ProductGallery
                product={product}
                slides={gallerySlides}
                activeIndex={activePhotoIndex}
                selectedShade={selectedShade}
                variantLabel={variantLabel}
                hasDiscount={hasDiscount}
                variant="modal"
                onChangeIndex={setActivePhotoIndex}
                onSelectShade={(shade) => handleSelectShade(shade, { syncGallery: false })}
              />
            </div>

            {/* Contiguous Purchase Module Right */}
            <div className="md:col-span-6 space-y-4 sm:space-y-5">
              
              <div>
                <h2 className="text-xl sm:text-2xl md:text-2xl lg:text-3xl font-serif-brand font-semibold text-[#592B40] leading-snug">
                  {product.name}
                </h2>
                <div className="mt-2 flex flex-wrap items-center gap-2.5">
                  <span className={`text-xl sm:text-2xl font-bold tabular-nums ${hasDiscount ? 'text-[#A84B68]' : 'text-[#592B40]'}`}>
                    {formatCOP(product.price)}
                  </span>
                  {hasDiscount && (
                    <>
                      <span className="text-sm text-[#7A4E63]/75 line-through decoration-[#A84B68]/45 tabular-nums">
                        {formatCOP(product.originalPrice!)}
                      </span>
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#FBF5F7] border border-[#DEC0CA]/85 text-[11px] text-[#A84B68] shadow-2xs">
                        <span aria-hidden="true" className="font-serif text-[9px]">✦</span>
                        <span className="font-serif-brand italic font-medium text-[#592B40]">Ahorras</span>
                        <span className="font-sans font-bold tabular-nums">
                          {formatCOP(product.originalPrice! - product.price)}
                        </span>
                      </span>
                    </>
                  )}
                </div>

                {isOutOfStock && (
                  <div className="mt-3 p-3 rounded-xl border bg-[#FDF0F3] border-[#A6203F]/30 text-[#A6203F] text-xs space-y-0.5">
                    <span className="font-semibold block">Agotado</span>
                    <p className="text-[11px] text-[#7A4E63] leading-snug">
                      Consúltanos por WhatsApp para avisarte apenas regrese.
                    </p>
                  </div>
                )}
              </div>

              {/* Shade Selector & WhatsApp Lifesaver Button */}
              {hasShades && selectedShade && (
                <div className="p-4 rounded-2xl bg-[#FBF5F7] border border-[#DEC0CA]/50 space-y-3 shadow-2xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs">
                      <span className="text-[#7A4E63] font-medium">
                        {variantLabel} seleccionado:{' '}
                      </span>
                      <strong className="text-[#592B40] font-semibold">
                        {selectedShade.name}
                      </strong>
                    </div>

                    {selectedShade.hint && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#F7ECEF] border border-[#DEC0CA]/45 text-[#592B40] text-[11px] font-medium">
                        <span className="text-[#A84B68] text-[10px]" aria-hidden="true">✦</span>
                        <span>{selectedShade.hint}</span>
                      </span>
                    )}
                  </div>

                  {/* Large w-9 h-9 Swatch Circles */}
                  <div className="flex items-center flex-wrap gap-3 pt-0.5">
                    {product.shades!.map((shade) => (
                      <SwatchCircle
                        key={shade.id}
                        colorHex={shade.colorHex}
                        finish={shade.finish}
                        name={shade.name}
                        stock={shade.stock}
                        isAvailable={isCatalogShadeAvailable(product, shade)}
                        size="lg"
                        isSelected={selectedShade.id === shade.id}
                        onClick={() => handleSelectShade(shade)}
                      />
                    ))}
                  </div>

                  {/* Subtle, editorial finish & availability note */}
                  <div className="pt-2.5 border-t border-[#DEC0CA]/35 flex flex-wrap items-center justify-between gap-y-1.5 gap-x-4 text-xs text-[#7A4E63]">
                    <div className="inline-flex items-center gap-1.5">
                      <span
                        className="w-2 h-2 rounded-full border border-[#592B40]/20 shrink-0"
                        style={{ backgroundColor: selectedShade.colorHex }}
                      />
                      <span>
                        Acabado{' '}
                        <span className="text-[#592B40] font-medium">
                          {selectedShade.finish === 'glossy'
                            ? 'gloss brillante'
                            : selectedShade.finish === 'shimmer'
                            ? 'iluminador perlado'
                            : 'mate aterciopelado'}
                        </span>
                      </span>
                    </div>

                    {!isCatalogShadeAvailable(product, selectedShade) && (
                      <span className="text-[#A6203F] bg-[#FDF0F3] px-2 py-0.5 rounded-full italic font-medium">
                        Agotado en este tono
                      </span>
                    )}
                  </div>

                  {/* Lifesaver Advisory Link */}
                  <div className="pt-3 border-t border-[#DEC0CA]/35 flex items-center justify-center">
                    <button
                      type="button"
                      onClick={handleShadeAdvisoryWhatsApp}
                      className="text-xs font-medium text-[#592B40] hover:text-[#A84B68] transition-colors inline-flex items-center justify-center gap-1.5 group cursor-pointer text-center leading-snug"
                    >
                      <MessageCircle className="w-3.5 h-3.5 text-[#215B44] shrink-0 translate-y-[0.5px] group-hover:scale-110 transition-transform" />
                      <span className="underline decoration-[#DEC0CA] underline-offset-4 group-hover:decoration-[#A84B68]">
                        ¿Dudas con tu tono? Te asesoramos por WhatsApp ♡
                      </span>
                    </button>
                  </div>
                </div>
              )}

              {/* Short description */}
              <p className="text-sm text-[#7A4E63] leading-relaxed font-sans">
                {product.description || product.shortDescription}
              </p>

              {/* Benefits checklist if available */}
              {product.benefits && product.benefits.length > 0 && (
                <div className="space-y-1.5 pt-2">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-[#592B40]">
                    Beneficios destacados:
                  </h4>
                  <ul className="space-y-1 text-xs text-[#7A4E63]">
                    {product.benefits.map((benefit, idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <Sparkles className="w-3.5 h-3.5 text-[#A84B68] shrink-0 mt-0.5" />
                        <span>{benefit}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Quantity Stepper and Actions */}
              <div className="pt-4 border-t border-[#DEC0CA]/35 space-y-3">
                <div className="flex items-center gap-4">
                  <span className="text-xs font-medium text-[#592B40]">Cantidad:</span>
                  <div className="flex items-center border border-[#DEC0CA]/60 rounded-xl overflow-hidden bg-[#FFFDFB]">
                    <button
                      type="button"
                      onClick={() => setQuantity(Math.max(1, quantity - 1))}
                      disabled={quantity <= 1 || isOutOfStock}
                      aria-label="Disminuir cantidad"
                      className="px-3 py-1.5 min-h-[32px] inline-flex items-center justify-center text-sm leading-none text-[#592B40] hover:bg-[#F7ECEF] disabled:opacity-40 transition-colors cursor-pointer"
                    >
                      -
                    </button>
                    <span className="px-3 py-1.5 min-h-[32px] inline-flex items-center justify-center text-xs font-semibold leading-none tabular-nums text-[#592B40] min-w-8 text-center">
                      {quantity}
                    </span>
                    <button
                      type="button"
                      onClick={() => setQuantity(Math.min(availableStock, quantity + 1))}
                      disabled={quantity >= availableStock || isOutOfStock}
                      aria-label="Aumentar cantidad"
                      className="px-3 py-1.5 min-h-[32px] inline-flex items-center justify-center text-sm leading-none text-[#592B40] hover:bg-[#F7ECEF] disabled:opacity-40 transition-colors cursor-pointer"
                    >
                      +
                    </button>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row md:flex-col lg:flex-row gap-3 pt-2">
                  <button
                    type="button"
                    onClick={handleAdd}
                    disabled={isOutOfStock}
                    className={`relative overflow-hidden flex-1 min-h-[48px] py-3 px-5 rounded-full font-semibold text-sm transition-[transform,border-color,box-shadow,background-color] duration-500 ease-out flex items-center justify-center cursor-pointer ${
                      isOutOfStock
                        ? 'bg-[#FDF0F3] text-[#A6203F]/75 border border-[#A6203F]/25 cursor-not-allowed'
                        : justAdded
                        ? 'bg-[#FBF5F7] border border-[#DEC0CA]/70 shadow-md active:scale-[0.975]'
                        : 'btn-dulzara-primary shadow-sm hover:shadow-md active:scale-98'
                    }`}
                  >
                    {!isOutOfStock && (
                      <span
                        aria-hidden="true"
                        className={`pointer-events-none absolute inset-0 rounded-full bg-gradient-to-r from-[#F7ECEF] via-[#FBF5F7] to-[#F7ECEF] transition-opacity duration-500 ease-out ${
                          justAdded ? 'opacity-100' : 'opacity-0'
                        }`}
                      />
                    )}

                    {!isOutOfStock && justAdded && addedBurstKey > 0 && (
                      <span
                        key={`modal-sweep-${addedBurstKey}`}
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 rounded-full overflow-hidden"
                      >
                        <span className="absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-white/80 to-transparent animate-dulzara-added-sweep" />
                      </span>
                    )}

                    <span
                      aria-hidden={justAdded}
                      className={`relative z-10 flex items-center justify-center gap-2 transition-all duration-400 ease-out ${
                        isOutOfStock ? 'text-[#A6203F]/75' : 'text-white'
                      } ${
                        justAdded
                          ? 'opacity-0 -translate-y-1 scale-[0.97] pointer-events-none'
                          : 'opacity-100 translate-y-0 scale-100'
                      }`}
                    >
                      <ShoppingBag className="w-4 h-4 shrink-0" />
                      <span className="whitespace-nowrap leading-none">
                        {hasShades && selectedShade
                          ? `Agregar ${selectedShade.name} ${quantity > 1 ? `(${quantity})` : ''} ✦`
                          : `Agregar ${quantity > 1 ? `(${quantity})` : ''} a la bolsa`}
                      </span>
                    </span>

                    {!isOutOfStock && (
                      <span
                        aria-hidden={!justAdded}
                        className={`pointer-events-none absolute inset-0 z-10 flex items-center justify-center gap-2 transition-all duration-400 ease-out ${
                          justAdded
                            ? 'opacity-100 translate-y-0 scale-100'
                            : 'opacity-0 translate-y-1 scale-[0.97]'
                        }`}
                      >
                        {stockLimitFeedback ? (
                          <span
                            key={`modal-limit-${addedBurstKey}`}
                            className="flex items-center justify-center gap-2 animate-dulzara-wink"
                          >
                            <span className="w-5 h-5 rounded-full bg-gradient-to-br from-[#BC6480] to-[#A84B68] text-white flex items-center justify-center shrink-0">
                              <Sparkles className="w-3 h-3" />
                            </span>
                            <span className="whitespace-nowrap leading-none text-[#592B40]">
                              {stockLimitFeedback.buttonLabel}
                            </span>
                          </span>
                        ) : (
                          <>
                            <span
                              key={`modal-check-${addedBurstKey}`}
                              className={`w-5 h-5 rounded-full bg-[#215B44] text-white flex items-center justify-center shrink-0 ${
                                addedBurstKey > 0 ? 'animate-dulzara-check-pop' : ''
                              }`}
                            >
                              <Check className="w-3 h-3 stroke-[2.8]" />
                            </span>
                            <span className="whitespace-nowrap leading-none text-[#592B40]">
                              ¡En tu bolsa!
                            </span>
                            {addedBurstTaps >= 2 ? (
                              <span
                                key={`modal-count-${addedBurstKey}`}
                                className="inline-flex items-center justify-center px-2 py-0.5 rounded-full bg-[#A84B68] text-white text-[11px] font-bold tabular-nums leading-none shadow-2xs shrink-0 animate-dulzara-count-pop"
                              >
                                +{addedBurstUnits}
                              </span>
                            ) : (
                              <span
                                key={`modal-star-${addedBurstKey}`}
                                aria-hidden="true"
                                className={`font-serif text-xs leading-none text-[#A84B68] shrink-0 ${
                                  addedBurstKey > 0 ? 'animate-dulzara-check-pop' : ''
                                }`}
                              >
                                ✦
                              </span>
                            )}
                          </>
                        )}
                      </span>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={handleDirectWhatsAppQuestion}
                    className="min-h-[48px] py-3 px-4 rounded-full bg-[#E8F3EC] border border-[#215B44]/35 text-[#215B44] hover:bg-[#215B44] hover:text-white text-xs font-semibold transition-colors flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
                    title="Consultar disponibilidad por WhatsApp"
                  >
                    <MessageCircle className="w-4 h-4 shrink-0" />
                    <span className="leading-none">Preguntar por WhatsApp</span>
                  </button>
                </div>

                {stockLimitFeedback && (
                  <div
                    key={`modal-limit-note-${addedBurstKey}`}
                    role="status"
                    aria-live="polite"
                    className="flex items-start gap-2 rounded-2xl bg-[#FBF5F7] border border-[#DEC0CA]/65 px-3 py-2 text-[11.5px] leading-snug text-[#592B40] animate-dulzara-pop"
                  >
                    <span
                      aria-hidden="true"
                      className="font-serif text-xs text-[#A84B68] mt-0.5 shrink-0"
                    >
                      ✦
                    </span>
                    <span>{stockLimitFeedback.message}</span>
                  </div>
                )}

                {estimatedDulzipuntos > 0 && (
                  <p className="text-[11px] text-[#7A4E63] text-center sm:text-left">
                    Con esta compra sumarías aprox.{' '}
                    <strong className="text-[#592B40] font-semibold tabular-nums">
                      {estimatedDulzipuntos} Dulzipuntos
                    </strong>{' '}
                    en{' '}
                    <a
                      href={CLUB_DULZARA_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() =>
                        trackClubDulzaraClick({
                          item_category: product.category,
                          cart_value_cop: product.price * quantity,
                          source_location: 'product_modal',
                        })
                      }
                      className="font-semibold text-[#A84B68] underline decoration-[#DEC0CA] underline-offset-2 hover:text-[#8F3B56]"
                    >
                      Club Dulzara ♡
                    </a>
                  </p>
                )}
              </div>

              {/* Mode of Use & Ingredients tabs */}
              {(product.howToUse || product.ingredients) && (
                <div className="pt-4 border-t border-[#DEC0CA]/35 space-y-3">
                  {product.howToUse && (
                    <div className="text-xs text-[#7A4E63]">
                      <span className="font-semibold text-[#592B40] block mb-0.5">Modo de uso:</span>
                      <p>{product.howToUse}</p>
                    </div>
                  )}
                  {product.ingredients && (
                    <div className="text-xs text-[#7A4E63]">
                      <span className="font-semibold text-[#592B40] block mb-0.5">Ingredientes clave:</span>
                      <p className="italic">{product.ingredients}</p>
                    </div>
                  )}
                </div>
              )}

              {/* Trust highlights at the very end */}
              <div className="p-3 sm:p-3.5 bg-[#FBF5F7] rounded-xl border border-[#DEC0CA]/45 space-y-1.5 sm:space-y-2 text-xs text-[#592B40]">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-[#A84B68] shrink-0" />
                  <span>Garantía de originalidad y frescura en cada fórmula</span>
                </div>
                <div className="flex items-center gap-2">
                  <Truck className="w-4 h-4 text-[#A84B68] shrink-0" />
                  <span>
                    {isOutOfStock
                      ? 'Consúltanos por WhatsApp para avisarte cuando vuelva a estar disponible'
                      : 'Domicilios en Barranquilla y Soledad · Coordinamos tu entrega por WhatsApp'}
                  </span>
                </div>
              </div>
            </div>

          </div>
        </div>

      </div>
    </div>
  );
};

