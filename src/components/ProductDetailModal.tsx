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
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { Product, Brand, ProductShade, SelectedShade } from '../types/store';
import { formatCOP, createWhatsAppUrl, getVariantLabel } from '../utils/formatters';
import { getProductSlug, getBrandSlug, CANONICAL_ORIGIN } from '../utils/seo';
import {
  isCatalogShadeAvailable,
  getMaxOrderQuantity,
} from '../utils/availability';
import { BeautyImage } from './BeautyImage';
import { SwatchCircle } from './SwatchCircle';

interface ProductDetailModalProps {
  product: Product | null;
  brand?: Brand | null;
  onNavigateBrand?: (brand: Brand) => void;
  onOpenFullPage?: (product: Product) => void;
  onClose: () => void;
  onAddToCart: (product: Product, quantity: number, selectedShade?: SelectedShade) => void;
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
  const [linkCopied, setLinkCopied] = useState(false);
  const [selectedShade, setSelectedShade] = useState<ProductShade | null>(null);
  const [activePhotoIndex, setActivePhotoIndex] = useState(0);
  const lastProductIdRef = useRef<string | null>(null);
  const addedTimerRef = useRef<number | null>(null);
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

  // Build deduplicated photo list (main image + additional gallery photos + shade photo if custom)
  const galleryPhotos = useMemo(() => {
    if (!product) return [];
    const urls: string[] = [];
    const seen = new Set<string>();
    const addUrl = (url?: string) => {
      const trimmed = String(url || '').trim();
      if (trimmed && !seen.has(trimmed)) {
        seen.add(trimmed);
        urls.push(trimmed);
      }
    };
    addUrl(product.imageUrl);
    if (Array.isArray(product.galleryImages)) {
      for (const extra of product.galleryImages) {
        addUrl(extra);
      }
    }
    if (selectedShade?.imageUrl) {
      addUrl(selectedShade.imageUrl);
    }
    return urls;
  }, [product, selectedShade?.imageUrl]);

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

  const safePhotoIndex =
    activePhotoIndex >= 0 && activePhotoIndex < galleryPhotos.length ? activePhotoIndex : 0;
  const displayImageUrl = galleryPhotos[safePhotoIndex] || product.imageUrl;

  const handleSelectShade = (shade: ProductShade) => {
    setSelectedShade(shade);
    if (shade.imageUrl?.trim()) {
      const trimmed = shade.imageUrl.trim();
      const idx = galleryPhotos.indexOf(trimmed);
      if (idx >= 0) {
        setActivePhotoIndex(idx);
      } else {
        setActivePhotoIndex(galleryPhotos.length);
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

    onAddToCart(product, quantity, shadePayload);
    if (addedTimerRef.current !== null) {
      window.clearTimeout(addedTimerRef.current);
    }
    setJustAdded(true);
    addedTimerRef.current = window.setTimeout(() => {
      setJustAdded(false);
      addedTimerRef.current = null;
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

  const handleDirectWhatsAppQuestion = () => {
    const shadeText =
      hasShades && selectedShade
        ? ` (${variantLabel}: ${selectedShade.name})`
        : '';
    const msg = `¡Hola Dulzara! Me interesa el producto: *${product.name}*${shadeText} con precio de ${formatCOP(product.price)}.\nEnlace: ${productDirectUrl}\n¿Tienen disponibilidad y me pueden dar más información?`;
    window.open(createWhatsAppUrl(whatsappNumber, msg), '_blank');
  };

  const handleShadeAdvisoryWhatsApp = () => {
    const msg = `¡Hola Dulzara! Quiero comprar el producto *${product.name}* (${productDirectUrl}) pero tengo dudas sobre cuál tono elegir, ¿me podrían asesorar?`;
    window.open(createWhatsAppUrl(whatsappNumber, msg), '_blank');
  };

  return (
    <div className="fixed inset-0 z-50 overflow-hidden bg-black/40 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6 animate-in fade-in duration-200">
      <div 
        className="fixed inset-0" 
        onClick={onClose} 
        aria-hidden="true" 
      />

      <div className="relative w-full max-w-4xl bg-white rounded-3xl shadow-xl overflow-hidden border border-[#E8BFCB]/50 z-10 max-h-[90dvh] flex flex-col animate-dulzara-pop">
        
        {/* Top close & share bar */}
        <div className="flex items-center justify-between px-4 sm:px-6 py-3.5 sm:py-4 border-b border-[#F7E5E9] bg-[#FFFDF9] shrink-0 gap-2">
          <div className="text-[11px] sm:text-xs uppercase tracking-[0.08em] text-[#B9788B] font-semibold min-w-0 flex items-center gap-1.5 truncate">
            <span className="truncate">
              {product.category}
              {product.subcategory ? ` › ${product.subcategory}` : ''}
            </span>
            <span aria-hidden="true">·</span>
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
                className="inline-flex items-center gap-1.5 text-[#382A30] hover:text-[#B9788B] transition-colors truncate"
              >
                <span className="truncate">{brand.name}</span>
              </a>
            ) : (
              <span className="truncate">Dulzara Original</span>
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
                className="hidden sm:inline-flex items-center px-2.5 py-1 text-[11px] font-semibold text-[#B9788B] hover:text-[#382A30] hover:bg-[#F7E5E9]/70 rounded-full transition-colors"
              >
                Ver página completa
              </a>
            )}
            <button
              type="button"
              onClick={handleShareProduct}
              aria-label="Compartir o copiar enlace directo de este producto"
              title="Compartir o copiar enlace directo de este producto"
              className="p-1.5 sm:px-2.5 sm:py-1 text-[11px] font-medium text-[#382A30]/80 hover:text-[#B9788B] bg-transparent sm:bg-[#F7E5E9]/60 hover:bg-[#F7E5E9] border border-transparent sm:border-[#E8BFCB]/70 rounded-full transition-colors flex items-center gap-1 sm:gap-1.5 cursor-pointer"
            >
              {linkCopied ? (
                <>
                  <Check className="w-4 h-4 sm:w-3.5 sm:h-3.5 text-emerald-700" />
                  <span className="text-emerald-700 font-semibold text-[10px] sm:text-[11px]">
                    <span className="sm:hidden">¡Copiado!</span>
                    <span className="hidden sm:inline">¡Enlace copiado!</span>
                  </span>
                </>
              ) : (
                <>
                  <Share2 className="w-4 h-4 sm:w-3.5 sm:h-3.5 text-[#B9788B]" />
                  <span className="hidden sm:inline">Compartir</span>
                </>
              )}
            </button>
            <button
              onClick={onClose}
              aria-label="Cerrar ventana"
              className="p-1.5 text-[#382A30]/60 hover:text-[#382A30] rounded-full hover:bg-[#F7E5E9] transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Modal Scrollable Content */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6 md:p-6 lg:p-8">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-5 sm:gap-6 md:gap-6 lg:gap-8 items-start">
            
            {/* Gallery Left Frame */}
            <div className="md:col-span-6 space-y-3">
              <div className="relative aspect-[4/3.6] sm:aspect-[16/11] md:aspect-square lg:aspect-square w-full rounded-2xl overflow-hidden border border-[#E8BFCB]/40 bg-[#F7E5E9]/20 shadow-xs">
                <BeautyImage
                  src={displayImageUrl}
                  alt={selectedShade ? `${product.name} - ${selectedShade.name}` : product.name}
                  category={product.category}
                  className="w-full h-full object-cover"
                />
                {hasDiscount && (
                  <div className="bg-[#B9788B]/95 backdrop-blur-xs text-white text-xs font-semibold px-3 py-1 rounded-full shadow-sm absolute top-3 left-3 z-10 tracking-wide">
                    Descuento
                  </div>
                )}

                {galleryPhotos.length > 1 && (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        setActivePhotoIndex((prev) =>
                          prev <= 0 ? galleryPhotos.length - 1 : prev - 1
                        )
                      }
                      aria-label="Foto anterior"
                      className="absolute left-2.5 top-1/2 -translate-y-1/2 z-10 p-1.5 rounded-full bg-white/90 hover:bg-white text-[#382A30] shadow-sm border border-[#E8BFCB]/60 cursor-pointer transition-colors"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setActivePhotoIndex((prev) =>
                          prev >= galleryPhotos.length - 1 ? 0 : prev + 1
                        )
                      }
                      aria-label="Foto siguiente"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 z-10 p-1.5 rounded-full bg-white/90 hover:bg-white text-[#382A30] shadow-sm border border-[#E8BFCB]/60 cursor-pointer transition-colors"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                    <span className="absolute bottom-2.5 right-2.5 z-10 px-2.5 py-0.5 rounded-full bg-[#382A30]/70 text-white text-[10px] font-semibold tabular-nums">
                      {safePhotoIndex + 1} / {galleryPhotos.length}
                    </span>
                  </>
                )}
              </div>

              {/* Multi-Photo Thumbnail Strip */}
              {galleryPhotos.length > 1 && (
                <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
                  {galleryPhotos.map((photoUrl, idx) => (
                    <button
                      key={`${photoUrl.slice(0, 32)}-${idx}`}
                      type="button"
                      onClick={() => setActivePhotoIndex(idx)}
                      aria-label={`Ver foto ${idx + 1}`}
                      className={`w-14 h-14 sm:w-16 sm:h-16 rounded-xl overflow-hidden border-2 shrink-0 transition-all cursor-pointer ${
                        idx === safePhotoIndex
                          ? 'border-[#B9788B] ring-2 ring-[#E8BFCB]/60'
                          : 'border-[#F0D9E0] opacity-75 hover:opacity-100'
                      }`}
                    >
                      <img
                        src={photoUrl}
                        alt={`${product.name} vista ${idx + 1}`}
                        className="w-full h-full object-cover"
                      />
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Contiguous Purchase Module Right */}
            <div className="md:col-span-6 space-y-4 sm:space-y-5">
              
              <div>
                <h2 className="text-xl sm:text-2xl md:text-2xl lg:text-3xl font-serif-brand font-semibold text-[#382A30] leading-snug">
                  {product.name}
                </h2>
                <div className="mt-2 flex flex-wrap items-baseline gap-2.5">
                  <span className="text-xl sm:text-2xl font-bold text-[#382A30] tabular-nums">
                    {formatCOP(product.price)}
                  </span>
                  {hasDiscount && (
                    <span className="text-sm text-[#382A30]/40 line-through tabular-nums">
                      {formatCOP(product.originalPrice!)}
                    </span>
                  )}
                </div>

                {isOutOfStock && (
                  <div className="mt-3 p-3 rounded-xl border bg-slate-50 border-slate-200 text-slate-700 text-xs space-y-0.5">
                    <span className="font-semibold block">Agotado</span>
                    <p className="text-[11px] opacity-85 leading-snug">
                      Consúltanos por WhatsApp para avisarte apenas regrese.
                    </p>
                  </div>
                )}
              </div>

              {/* Shade Selector & WhatsApp Lifesaver Button */}
              {hasShades && selectedShade && (
                <div className="p-4 rounded-2xl bg-[#FFFDF9] border border-[#E8BFCB]/60 space-y-3 shadow-2xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs">
                      <span className="text-[#382A30]/70 font-medium">
                        {variantLabel} seleccionado:{' '}
                      </span>
                      <strong className="text-[#382A30] font-semibold">
                        {selectedShade.name}
                      </strong>
                    </div>

                    {selectedShade.hint && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#F7E5E9]/80 text-[#382A30]/90 text-[11px] font-medium">
                        <span className="text-[#B9788B] text-[10px]" aria-hidden="true">✦</span>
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
                  <div className="pt-2.5 border-t border-[#E8BFCB]/35 flex flex-wrap items-center justify-between gap-y-1.5 gap-x-4 text-xs text-[#382A30]/70">
                    <div className="inline-flex items-center gap-1.5">
                      <span
                        className="w-2 h-2 rounded-full border border-[#382A30]/15 shrink-0"
                        style={{ backgroundColor: selectedShade.colorHex }}
                      />
                      <span>
                        Acabado{' '}
                        <span className="text-[#382A30] font-medium">
                          {selectedShade.finish === 'glossy'
                            ? 'gloss brillante'
                            : selectedShade.finish === 'shimmer'
                            ? 'iluminador perlado'
                            : 'mate aterciopelado'}
                        </span>
                      </span>
                    </div>

                    {!isCatalogShadeAvailable(product, selectedShade) && (
                      <span className="text-[#B9788B] italic font-medium">
                        Agotado en este tono
                      </span>
                    )}
                  </div>

                  {/* Lifesaver Advisory Link */}
                  <div className="pt-3 border-t border-[#E8BFCB]/35 flex items-center justify-center">
                    <button
                      type="button"
                      onClick={handleShadeAdvisoryWhatsApp}
                      className="text-xs font-medium text-[#B9788B] hover:text-[#382A30] transition-colors inline-flex items-center justify-center gap-1.5 group cursor-pointer text-center leading-snug"
                    >
                      <MessageCircle className="w-3.5 h-3.5 text-[#25D366] shrink-0 translate-y-[0.5px] group-hover:scale-110 transition-transform" />
                      <span className="underline decoration-[#E8BFCB] underline-offset-4 group-hover:decoration-[#B9788B]">
                        ¿Dudas con tu tono ideal? Te asesoramos por WhatsApp 💕
                      </span>
                    </button>
                  </div>
                </div>
              )}

              {/* Short description */}
              <p className="text-sm text-[#382A30]/80 leading-relaxed font-sans">
                {product.description || product.shortDescription}
              </p>

              {/* Benefits checklist if available */}
              {product.benefits && product.benefits.length > 0 && (
                <div className="space-y-1.5 pt-2">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-[#382A30]">
                    Beneficios destacados:
                  </h4>
                  <ul className="space-y-1 text-xs text-[#382A30]/80">
                    {product.benefits.map((benefit, idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <Sparkles className="w-3.5 h-3.5 text-[#B9788B] shrink-0 mt-0.5" />
                        <span>{benefit}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Quantity Stepper and Actions */}
              <div className="pt-4 border-t border-[#F7E5E9] space-y-3">
                <div className="flex items-center gap-4">
                  <span className="text-xs font-medium text-[#382A30]">Cantidad:</span>
                  <div className="flex items-center border border-[#E8BFCB] rounded-xl overflow-hidden bg-white">
                    <button
                      onClick={() => setQuantity(Math.max(1, quantity - 1))}
                      disabled={quantity <= 1 || isOutOfStock}
                      className="px-3 py-1.5 text-sm text-[#382A30] hover:bg-[#F7E5E9] disabled:opacity-40 transition-colors"
                    >
                      -
                    </button>
                    <span className="px-3 py-1.5 text-xs font-semibold tabular-nums text-[#382A30] min-w-8 text-center">
                      {quantity}
                    </span>
                    <button
                      onClick={() => setQuantity(Math.min(availableStock, quantity + 1))}
                      disabled={quantity >= availableStock || isOutOfStock}
                      className="px-3 py-1.5 text-sm text-[#382A30] hover:bg-[#F7E5E9] disabled:opacity-40 transition-colors"
                    >
                      +
                    </button>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row md:flex-col lg:flex-row gap-3 pt-2">
                  <button
                    onClick={handleAdd}
                    disabled={isOutOfStock}
                    className={`flex-1 py-3.5 px-6 rounded-full font-medium text-sm transition-all flex items-center justify-center gap-2 ${
                      isOutOfStock
                        ? 'bg-slate-100 text-slate-400 cursor-not-allowed'
                        : justAdded
                        ? 'bg-emerald-700 text-white'
                        : 'bg-[#B9788B] hover:bg-[#a6687a] text-white shadow-sm active:scale-98'
                    }`}
                  >
                    {justAdded ? (
                      <>
                        <Check className="w-4 h-4" />
                        <span>¡Agregado a la bolsa!</span>
                      </>
                    ) : (
                      <>
                        <ShoppingBag className="w-4 h-4" />
                        <span>
                          {hasShades && selectedShade
                            ? `Agregar ${selectedShade.name} ${quantity > 1 ? `(${quantity})` : ''} ✦`
                            : `Agregar ${quantity > 1 ? `(${quantity})` : ''} a la bolsa`}
                        </span>
                      </>
                    )}
                  </button>

                  <button
                    onClick={handleDirectWhatsAppQuestion}
                    className="py-3 px-4 rounded-full border border-[#25D366] text-[#128C7E] hover:bg-[#25D366]/10 text-xs font-medium transition-colors flex items-center justify-center gap-1.5"
                    title="Consultar disponibilidad por WhatsApp"
                  >
                    <MessageCircle className="w-4 h-4 text-[#25D366]" />
                    <span>Preguntar por WhatsApp</span>
                  </button>
                </div>
              </div>

              {/* Mode of Use & Ingredients tabs */}
              {(product.howToUse || product.ingredients) && (
                <div className="pt-4 border-t border-[#F7E5E9] space-y-3">
                  {product.howToUse && (
                    <div className="text-xs text-[#382A30]/80">
                      <span className="font-semibold text-[#382A30] block mb-0.5">Modo de uso:</span>
                      <p>{product.howToUse}</p>
                    </div>
                  )}
                  {product.ingredients && (
                    <div className="text-xs text-[#382A30]/70">
                      <span className="font-semibold text-[#382A30] block mb-0.5">Ingredientes clave:</span>
                      <p className="italic">{product.ingredients}</p>
                    </div>
                  )}
                </div>
              )}

              {/* Trust highlights at the very end */}
              <div className="p-3 sm:p-3.5 bg-[#F7E5E9]/40 rounded-xl border border-[#E8BFCB]/30 space-y-1.5 sm:space-y-2 text-xs text-[#382A30]/80">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-[#B9788B] shrink-0" />
                  <span>Garantía de originalidad y frescura en cada fórmula</span>
                </div>
                <div className="flex items-center gap-2">
                  <Truck className="w-4 h-4 text-[#B9788B] shrink-0" />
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

