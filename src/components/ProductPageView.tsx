import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ChevronRight,
  Check,
  Copy,
  MessageCircle,
  Share2,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Truck,
} from 'lucide-react';
import {
  Brand,
  CategoryItem,
  Product,
  ProductShade,
  SelectedShade,
  StoreSettings,
} from '../types/store';
import {
  formatCOP,
  createWhatsAppUrl,
  getVariantLabel,
} from '../utils/formatters';
import {
  CANONICAL_ORIGIN,
  getBrandSlug,
  getCategorySlug,
  getProductSlug,
  getSubcategorySlug,
} from '../utils/seo';
import {
  getMaxOrderQuantity,
  isCatalogProductAvailable,
  isCatalogShadeAvailable,
} from '../utils/availability';
import { SwatchCircle } from './SwatchCircle';
import { ProductCard } from './ProductCard';
import { ProductGallery, buildProductGallerySlides } from './ProductGallery';

interface ProductPageViewProps {
  product: Product | null;
  hasLoadedCatalog: boolean;
  brand: Brand | null;
  brandsById: Map<string, Brand>;
  categories: CategoryItem[];
  customerProducts: Product[];
  inCartProductIds: Set<string>;
  settings: StoreSettings;
  onAddToCart: (
    product: Product,
    quantity: number,
    selectedShade?: SelectedShade
  ) => { addedQuantity: number; totalInCart: number; maxStock: number; hitLimit: boolean } | void;
  onOpenProduct: (product: Product) => void;
  onQuickView: (product: Product) => void;
  onNavigateHome: () => void;
  onNavigateCatalog: () => void;
  onNavigateBack?: () => void;
  backLabel?: string;
  backHref?: string;
  onNavigateCategories: () => void;
  onNavigateCategory: (category: string, subcategory?: string | null) => void;
  onNavigateBrand: (brand: Brand) => void;
}

export const ProductPageView: React.FC<ProductPageViewProps> = ({
  product,
  hasLoadedCatalog,
  brand,
  brandsById,
  categories,
  customerProducts,
  inCartProductIds,
  settings,
  onAddToCart,
  onOpenProduct,
  onQuickView,
  onNavigateHome,
  onNavigateCatalog,
  onNavigateBack,
  backLabel,
  backHref,
  onNavigateCategories,
  onNavigateCategory,
  onNavigateBrand,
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
    return () => {
      if (addedTimerRef.current !== null) window.clearTimeout(addedTimerRef.current);
      if (resetBurstTimerRef.current !== null) window.clearTimeout(resetBurstTimerRef.current);
      if (stockNoticeTimerRef.current !== null) window.clearTimeout(stockNoticeTimerRef.current);
      if (copiedTimerRef.current !== null) window.clearTimeout(copiedTimerRef.current);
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
          const updatedSame = product.shades!.find((s) => s.id === prev.id);
          if (updatedSame) return updatedSame;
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

  const gallerySlides = useMemo(
    () => (product ? buildProductGallerySlides(product) : []),
    [product]
  );

  // Same brand real products (up to 5)
  const sameBrandProducts = useMemo(() => {
    if (!product || !brand) return [];
    return customerProducts
      .filter(
        (p) =>
          p.id !== product.id &&
          p.isRecognizedBrand &&
          p.brandId === brand.id &&
          isCatalogProductAvailable(p)
      )
      .slice(0, 5);
  }, [product, brand, customerProducts]);

  // Related category / subcategory real products (up to 5, prioritizing same subcategory)
  const relatedProducts = useMemo(() => {
    if (!product) return [];
    const sameBrandIds = new Set(sameBrandProducts.map((p) => p.id));
    const sameCategory = customerProducts.filter(
      (p) =>
        p.id !== product.id &&
        !sameBrandIds.has(p.id) &&
        p.category.toLowerCase() === product.category.toLowerCase() &&
        isCatalogProductAvailable(p)
    );

    if (product.subcategory) {
      const subLower = product.subcategory.toLowerCase();
      sameCategory.sort((a, b) => {
        const aMatch = (a.subcategory || '').toLowerCase() === subLower ? 0 : 1;
        const bMatch = (b.subcategory || '').toLowerCase() === subLower ? 0 : 1;
        return aMatch - bMatch;
      });
    }

    return sameCategory.slice(0, 5);
  }, [product, customerProducts, sameBrandProducts]);

  const handleLinkClick = (
    e: React.MouseEvent<HTMLAnchorElement>,
    callback: () => void
  ) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    callback();
  };

  if (!product && !hasLoadedCatalog) {
    return (
      <section className="py-10 sm:py-14 max-w-7xl mx-auto px-3.5 sm:px-6 lg:px-8 space-y-8">
        <div className="h-4 w-56 rounded-full bg-[#F7E5E9]/70 animate-pulse" />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 animate-pulse">
          <div className="lg:col-span-6 aspect-square rounded-3xl bg-[#F7E5E9]/50" />
          <div className="lg:col-span-6 space-y-4">
            <div className="h-8 w-3/4 rounded-full bg-[#F7E5E9]/75" />
            <div className="h-6 w-36 rounded-full bg-[#F7E5E9]/60" />
            <div className="h-24 w-full rounded-2xl bg-[#F7E5E9]/45" />
            <div className="h-12 w-full rounded-full bg-[#F7E5E9]/60" />
          </div>
        </div>
      </section>
    );
  }

  if (!product) {
    return (
      <section className="py-14 sm:py-20 max-w-3xl mx-auto px-4 text-center space-y-5">
        <div className="w-16 h-16 rounded-full bg-[#F7E5E9] flex items-center justify-center mx-auto text-[#B9788B]">
          <Sparkles className="w-7 h-7" />
        </div>
        <div className="space-y-2">
          <h1 className="text-2xl sm:text-3xl font-serif-brand font-semibold text-[#382A30]">
            No encontramos este producto
          </h1>
          <p className="text-xs sm:text-sm text-[#382A30]/70 max-w-md mx-auto">
            Es posible que el enlace haya cambiado o que la referencia ya no esté publicada en nuestro catálogo.
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          <a
            href="/catalogo"
            onClick={(e) => handleLinkClick(e, onNavigateCatalog)}
            className="px-5 py-2.5 bg-[#B9788B] hover:bg-[#a6687a] text-white text-xs sm:text-sm font-semibold rounded-full transition-all shadow-xs"
          >
            Explorar catálogo completo
          </a>
          <a
            href="/categorias"
            onClick={(e) => handleLinkClick(e, onNavigateCategories)}
            className="px-5 py-2.5 bg-white hover:bg-[#F7E5E9]/60 text-[#382A30] border border-[#E8BFCB] text-xs sm:text-sm font-semibold rounded-full transition-colors"
          >
            Ver categorías
          </a>
        </div>
      </section>
    );
  }

  const productSlug = getProductSlug(product);
  const productDirectUrl = `${CANONICAL_ORIGIN}/productos/${productSlug}`;
  const categorySlug = getCategorySlug(product.category, categories);
  const subcategorySlug = product.subcategory
    ? getSubcategorySlug(product.subcategory, product.category, categories)
    : null;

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
    if (addedTimerRef.current !== null) window.clearTimeout(addedTimerRef.current);
    if (resetBurstTimerRef.current !== null) window.clearTimeout(resetBurstTimerRef.current);
    if (stockNoticeTimerRef.current !== null) window.clearTimeout(stockNoticeTimerRef.current);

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

  const handleCopyOrShare = async () => {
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
      // Fall back to clipboard copy
    }

    try {
      await navigator.clipboard.writeText(shareUrl);
      if (copiedTimerRef.current !== null) window.clearTimeout(copiedTimerRef.current);
      setLinkCopied(true);
      copiedTimerRef.current = window.setTimeout(() => {
        setLinkCopied(false);
        copiedTimerRef.current = null;
      }, 2200);
    } catch {
      // Ignored
    }
  };

  const shareWhatsAppHref = `https://wa.me/?text=${encodeURIComponent(
    `Mira este producto en Dulzara: ${product.name} (${formatCOP(product.price)}) ${productDirectUrl}`
  )}`;

  const handleDirectWhatsAppQuestion = () => {
    const shadeText =
      hasShades && selectedShade ? ` (${variantLabel}: ${selectedShade.name})` : '';
    const msg = `¡Hola Dulzara! Me interesa el producto: *${product.name}*${shadeText} con precio de ${formatCOP(product.price)}.\nEnlace: ${productDirectUrl}\n¿Tienen disponibilidad y me pueden dar más información?`;
    window.open(createWhatsAppUrl(settings.whatsappNumber, msg), '_blank', 'noopener,noreferrer');
  };

  const handleShadeAdvisoryWhatsApp = () => {
    const msg = `¡Hola Dulzara! Quiero comprar el producto *${product.name}* (${productDirectUrl}) pero tengo dudas sobre cuál tono elegir, ¿me podrían asesorar?`;
    window.open(createWhatsAppUrl(settings.whatsappNumber, msg), '_blank', 'noopener,noreferrer');
  };

  const resolvedBackHandler =
    onNavigateBack ||
    (() =>
      product.category
        ? onNavigateCategory(product.category, product.subcategory || null)
        : onNavigateCatalog());
  const resolvedBackHref =
    backHref ||
    (subcategorySlug
      ? `/categorias/${categorySlug}/${subcategorySlug}`
      : product.category
      ? `/categorias/${categorySlug}`
      : '/catalogo');
  const resolvedBackLabel =
    backLabel ||
    (product.subcategory
      ? `Volver a ${product.subcategory}`
      : product.category
      ? `Volver a ${product.category}`
      : 'Volver al catálogo');

  return (
    <article className="py-5 sm:py-8 lg:py-10 max-w-7xl mx-auto px-3.5 sm:px-6 lg:px-8 space-y-6 sm:space-y-8">
      {/* Clean Breadcrumbs & Centered Organic Return Ribbon */}
      <div className="flex flex-col items-center gap-2.5">
        <nav
          aria-label="Ruta de navegación"
          className="flex items-center justify-center flex-wrap gap-1.5 text-[11.5px] text-[#382A30]/55"
        >
          <a
            href="/"
            onClick={(e) => handleLinkClick(e, onNavigateHome)}
            className="hover:text-[#B9788B] transition-colors"
          >
            Inicio
          </a>
          <ChevronRight className="w-3.5 h-3.5 text-[#E8BFCB]" aria-hidden="true" />
          <a
            href="/categorias"
            onClick={(e) => handleLinkClick(e, onNavigateCategories)}
            className="hover:text-[#B9788B] transition-colors"
          >
            Categorías
          </a>
          <ChevronRight className="w-3.5 h-3.5 text-[#E8BFCB]" aria-hidden="true" />
          <a
            href={`/categorias/${categorySlug}`}
            onClick={(e) =>
              handleLinkClick(e, () => onNavigateCategory(product.category, null))
            }
            className={`hover:text-[#B9788B] transition-colors ${
              !(product.subcategory && subcategorySlug)
                ? 'text-[#382A30]/85 font-medium'
                : ''
            }`}
          >
            {product.category}
          </a>
          {product.subcategory && subcategorySlug && (
            <>
              <ChevronRight className="w-3.5 h-3.5 text-[#E8BFCB]" aria-hidden="true" />
              <a
                href={`/categorias/${categorySlug}/${subcategorySlug}`}
                onClick={(e) =>
                  handleLinkClick(e, () =>
                    onNavigateCategory(product.category, product.subcategory || null)
                  )
                }
                className="text-[#382A30]/85 font-medium hover:text-[#B9788B] transition-colors"
              >
                {product.subcategory}
              </a>
            </>
          )}
        </nav>

        <div className="w-full flex items-center justify-center gap-3 sm:gap-4">
          <span
            aria-hidden="true"
            className="h-px flex-1 max-w-[64px] sm:max-w-[120px] bg-gradient-to-r from-transparent to-[#E8BFCB]/75"
          />
          <a
            href={resolvedBackHref}
            onClick={(e) => handleLinkClick(e, resolvedBackHandler)}
            className="group/back inline-flex items-center gap-2.5 pl-1.5 pr-4 py-1.5 rounded-full bg-[#FFFDF9] hover:bg-[#FDF2F5] border border-[#E8BFCB]/90 hover:border-[#B9788B] shadow-[0_2px_10px_-4px_rgba(185,120,139,0.28)] hover:shadow-[0_6px_16px_-5px_rgba(185,120,139,0.4)] hover:-translate-y-0.5 active:translate-y-0 active:scale-[0.98] transition-all duration-250"
          >
            <span className="w-7 h-7 rounded-full bg-[#F7E5E9] group-hover/back:bg-[#B9788B] text-[#A66377] group-hover/back:text-white inline-flex items-center justify-center transition-colors duration-250">
              <ArrowLeft className="w-3.5 h-3.5 transition-transform duration-250 group-hover/back:-translate-x-0.5" />
            </span>
            <span className="font-sans text-xs font-semibold text-[#5E3543] group-hover/back:text-[#382A30] tracking-[-0.01em] transition-colors">
              {resolvedBackLabel}
            </span>
            <span
              aria-hidden="true"
              className="font-serif text-[10px] leading-none text-[#D495A7] group-hover/back:text-[#B9788B] group-hover/back:rotate-45 transition-all duration-300"
            >
              ✦
            </span>
          </a>
          <span
            aria-hidden="true"
            className="h-px flex-1 max-w-[64px] sm:max-w-[120px] bg-gradient-to-l from-transparent to-[#E8BFCB]/75"
          />
        </div>
      </div>

      {/* Top Category + Brand Strip Positioned Clearly Above the Product Showcase */}
      <div className="flex flex-wrap items-center justify-center lg:justify-start gap-2 text-xs">
        <a
          href={`/categorias/${categorySlug}`}
          onClick={(e) =>
            handleLinkClick(e, () => onNavigateCategory(product.category, null))
          }
          className="uppercase tracking-[0.11em] font-semibold text-[#B9788B] hover:text-[#382A30] transition-colors"
        >
          {product.category}
        </a>
        {product.subcategory && subcategorySlug && (
          <>
            <span aria-hidden="true" className="text-[#D4A5B3]">›</span>
            <a
              href={`/categorias/${categorySlug}/${subcategorySlug}`}
              onClick={(e) =>
                handleLinkClick(e, () =>
                  onNavigateCategory(product.category, product.subcategory || null)
                )
              }
              className="uppercase tracking-[0.09em] font-medium text-[#7D6670] hover:text-[#B9788B] transition-colors"
            >
              {product.subcategory}
            </a>
          </>
        )}
        {brand && (
          <>
            <span aria-hidden="true" className="text-[#D4A5B3]">·</span>
            <a
              href={`/marcas/${getBrandSlug(brand)}`}
              onClick={(e) => handleLinkClick(e, () => onNavigateBrand(brand))}
              className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white border border-[#E8BFCB]/80 hover:border-[#B9788B] text-[#382A30] font-semibold text-[11px] transition-colors"
            >
              {brand.logoUrl && (
                <img
                  src={brand.logoUrl}
                  alt={brand.name}
                  loading="lazy"
                  decoding="async"
                  referrerPolicy="no-referrer"
                  className="w-4 h-4 object-contain shrink-0"
                />
              )}
              <span>{brand.name}</span>
            </a>
          </>
        )}
      </div>

      {/* Main Product Showcase (Compact Gallery Left + Contiguous Purchase Module Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-9 items-start">
        {/* Left: All-Shades Multi-Photo Gallery with Live Shade Captions */}
        <div className="lg:col-span-6 lg:sticky lg:top-24">
          <ProductGallery
            product={product}
            slides={gallerySlides}
            activeIndex={activePhotoIndex}
            selectedShade={selectedShade}
            variantLabel={variantLabel}
            hasDiscount={hasDiscount}
            priority={true}
            variant="page"
            onChangeIndex={setActivePhotoIndex}
            onSelectShade={(shade) => handleSelectShade(shade, { syncGallery: false })}
          />
        </div>

        {/* Right: Unified, Compact Contiguous Purchase Module */}
        <div className="lg:col-span-6 space-y-4">
          {/* Product Title & Price */}
          <div className="space-y-1.5">
            <h1 className="text-2xl sm:text-3xl lg:text-4xl font-serif-brand font-semibold text-[#382A30] leading-tight">
              {product.name}
            </h1>

            <div className="flex flex-wrap items-baseline gap-2.5 pt-0.5">
              <span className="text-2xl sm:text-3xl font-bold text-[#382A30] tabular-nums">
                {formatCOP(product.price)}
              </span>
              {hasDiscount && (
                <span className="text-base text-[#382A30]/45 line-through tabular-nums">
                  {formatCOP(product.originalPrice!)}
                </span>
              )}
            </div>

            {isOutOfStock && (
              <div className="mt-2 p-3 rounded-2xl border bg-slate-50 border-slate-200 text-slate-700 text-xs space-y-0.5">
                <span className="font-semibold block">Agotado</span>
                <p className="text-[11.5px] opacity-85 leading-snug">
                  Consúltanos por WhatsApp para avisarte apenas regrese.
                </p>
              </div>
            )}
          </div>

          {/* Unified Purchase Card: Compact Shades Above + Inline Quantity & Prominent Buy CTA + Quiet Utilities Below */}
          <div className="p-3.5 sm:p-4.5 rounded-2xl bg-white border border-[#E8BFCB]/65 shadow-2xs space-y-3.5">
            {hasShades && selectedShade && (
              <div className="space-y-2.5 pb-3 border-b border-[#F7E5E9]">
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                  <div className="flex flex-wrap items-center gap-1.5 text-xs sm:text-[13px] min-w-0">
                    <span className="text-[#382A30]/65 font-medium">
                      {variantLabel}:
                    </span>
                    <strong className="text-[#382A30] font-semibold">
                      {selectedShade.name}
                    </strong>
                    <span aria-hidden="true" className="text-[#D4A5B3]">·</span>
                    <span className="text-[11.5px] text-[#7D6670]">
                      {selectedShade.finish === 'glossy'
                        ? 'Gloss'
                        : selectedShade.finish === 'shimmer'
                        ? 'Perlado'
                        : 'Mate'}
                    </span>
                    {!isCatalogShadeAvailable(product, selectedShade) && (
                      <span className="text-[11px] font-medium text-[#B9788B] italic">
                        · Agotado
                      </span>
                    )}
                  </div>

                  {selectedShade.hint && (
                    <span className="text-[11px] text-[#7D6670] font-medium truncate max-w-full">
                      <span className="text-[#B9788B] mr-1" aria-hidden="true">✦</span>
                      {selectedShade.hint}
                    </span>
                  )}
                </div>

                <div className="flex items-center flex-wrap gap-2.5">
                  {product.shades!.map((shade) => (
                    <SwatchCircle
                      key={shade.id}
                      colorHex={shade.colorHex}
                      finish={shade.finish}
                      name={shade.name}
                      stock={shade.stock}
                      isAvailable={isCatalogShadeAvailable(product, shade)}
                      size="md"
                      isSelected={selectedShade.id === shade.id}
                      onClick={() => handleSelectShade(shade)}
                    />
                  ))}
                </div>
              </div>
            )}

            {/* Inline Quantity Stepper + Dominant Dulzara Rose Add-to-Bag CTA */}
            <div className="flex items-stretch gap-2.5">
              <div
                aria-label="Cantidad"
                className="flex items-center border border-[#E8BFCB] rounded-full overflow-hidden bg-[#FFFDF9] shrink-0"
              >
                <button
                  type="button"
                  onClick={() => setQuantity(Math.max(1, quantity - 1))}
                  disabled={quantity <= 1 || isOutOfStock}
                  aria-label="Disminuir cantidad"
                  className="px-3 sm:px-3.5 h-full text-sm font-semibold text-[#382A30] hover:bg-[#F7E5E9] disabled:opacity-35 transition-colors cursor-pointer"
                >
                  -
                </button>
                <span className="px-2 sm:px-2.5 text-xs sm:text-sm font-bold tabular-nums text-[#382A30] min-w-7 text-center">
                  {quantity}
                </span>
                <button
                  type="button"
                  onClick={() => setQuantity(Math.min(availableStock, quantity + 1))}
                  disabled={quantity >= availableStock || isOutOfStock}
                  aria-label="Aumentar cantidad"
                  className="px-3 sm:px-3.5 h-full text-sm font-semibold text-[#382A30] hover:bg-[#F7E5E9] disabled:opacity-35 transition-colors cursor-pointer"
                >
                  +
                </button>
              </div>

              <button
                type="button"
                onClick={handleAdd}
                disabled={isOutOfStock}
                className={`group/buy relative overflow-hidden flex-1 min-w-0 py-3.5 px-3.5 sm:px-5 rounded-full font-bold text-[13.5px] sm:text-[15px] tracking-[0.01em] transition-[transform,border-color,box-shadow] duration-500 ease-out flex items-center justify-center cursor-pointer ${
                  isOutOfStock
                    ? 'bg-slate-100 text-slate-400 border border-transparent cursor-not-allowed'
                    : justAdded
                    ? 'bg-gradient-to-r from-[#B76E84] via-[#A3576E] to-[#B87086] border border-[#D596A8] shadow-[0_8px_22px_-6px_rgba(185,120,139,0.38)] active:scale-[0.975]'
                    : 'bg-gradient-to-r from-[#B76E84] via-[#A3576E] to-[#B87086] hover:from-[#A85F75] hover:via-[#944A61] hover:to-[#A85F75] border border-white/25 hover:-translate-y-0.5 active:translate-y-0 active:scale-[0.985] animate-dulzara-cta-halo'
                }`}
              >
                {/* Smoothly crossfaded Blush-Pearl confirmation surface (avoids abrupt CSS gradient swap) */}
                {!isOutOfStock && (
                  <span
                    aria-hidden="true"
                    className={`pointer-events-none absolute inset-0 rounded-full bg-gradient-to-r from-[#FCECEF] via-[#FFF6F8] to-[#F9E3E9] transition-opacity duration-500 ease-out ${
                      justAdded ? 'opacity-100' : 'opacity-0'
                    }`}
                  />
                )}

                {/* Fresh luminous pearl sweep re-triggered on every tap (including repeated adds) */}
                {!isOutOfStock && justAdded && addedBurstKey > 0 && (
                  <span
                    key={`sweep-${addedBurstKey}`}
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 rounded-full overflow-hidden"
                  >
                    <span className="absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-white/80 to-transparent animate-dulzara-added-sweep" />
                  </span>
                )}

                {!isOutOfStock && (
                  <span
                    aria-hidden="true"
                    className={`pointer-events-none absolute inset-0 rounded-full overflow-hidden transition-opacity duration-300 ${
                      justAdded ? 'opacity-0' : 'opacity-100'
                    }`}
                  >
                    <span className="absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-white/30 to-transparent animate-dulzara-cta-sheen" />
                  </span>
                )}

                {/* Default CTA Content (stays in flow for zero layout shift, smoothly crossfades) */}
                <span
                  aria-hidden={justAdded}
                  className={`relative z-10 flex items-center justify-center gap-2 transition-all duration-400 ease-out ${
                    isOutOfStock ? 'text-slate-400' : 'text-white'
                  } ${
                    justAdded
                      ? 'opacity-0 -translate-y-1 scale-[0.97] pointer-events-none'
                      : 'opacity-100 translate-y-0 scale-100'
                  }`}
                >
                  <span className="w-6 h-6 sm:w-7 sm:h-7 rounded-full bg-white/18 flex items-center justify-center shrink-0">
                    <ShoppingBag
                      className={`w-3.5 h-3.5 sm:w-4 sm:h-4 ${
                        !isOutOfStock ? 'animate-dulzara-bag-tilt' : ''
                      }`}
                    />
                  </span>
                  <span className="whitespace-nowrap leading-snug">
                    {isOutOfStock ? 'Agotado' : 'Agregar a la bolsa'}
                  </span>
                  {!isOutOfStock && (
                    <span className="hidden sm:inline-flex items-center pl-2 ml-0.5 border-l border-white/30 text-sm font-bold tabular-nums shrink-0">
                      {formatCOP(product.price * quantity)}
                    </span>
                  )}
                </span>

                {/* Added Confirmation / Playful Stock-Limit Content */}
                {!isOutOfStock && (
                  <span
                    aria-hidden={!justAdded}
                    className={`pointer-events-none absolute inset-0 z-10 flex items-center justify-center gap-2 px-3 transition-all duration-400 ease-out ${
                      justAdded
                        ? 'opacity-100 translate-y-0 scale-100'
                        : 'opacity-0 translate-y-1 scale-[0.97]'
                    }`}
                  >
                    {stockLimitFeedback ? (
                      <span
                        key={`limit-${addedBurstKey}`}
                        className="flex items-center justify-center gap-2 animate-dulzara-wink"
                      >
                        <span className="w-6 h-6 sm:w-7 sm:h-7 rounded-full bg-gradient-to-br from-[#D99BB0] to-[#B9788B] text-white flex items-center justify-center shrink-0 shadow-[0_3px_10px_-2px_rgba(185,120,139,0.45)]">
                          <Sparkles className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                        </span>
                        <span className="whitespace-nowrap leading-snug text-[#7D374E]">
                          {stockLimitFeedback.buttonLabel}
                        </span>
                      </span>
                    ) : (
                      <>
                        <span
                          key={`check-${addedBurstKey}`}
                          className={`w-6 h-6 sm:w-7 sm:h-7 rounded-full bg-gradient-to-br from-[#C68095] to-[#A45870] text-white flex items-center justify-center shrink-0 shadow-[0_3px_10px_-2px_rgba(164,88,112,0.5)] ${
                            addedBurstKey > 0 ? 'animate-dulzara-check-pop' : ''
                          }`}
                        >
                          <Check className="w-3.5 h-3.5 sm:w-4 sm:h-4 stroke-[2.8]" />
                        </span>
                        <span className="whitespace-nowrap leading-snug text-[#7D374E]">
                          ¡En tu bolsa!
                        </span>
                        {addedBurstTaps >= 2 ? (
                          <span
                            key={`count-${addedBurstKey}`}
                            className="inline-flex items-center justify-center px-2 py-0.5 rounded-full bg-[#B9788B] text-white text-[11px] font-bold tabular-nums leading-none shadow-2xs shrink-0 animate-dulzara-count-pop"
                          >
                            +{addedBurstUnits}
                          </span>
                        ) : (
                          <span
                            key={`star-${addedBurstKey}`}
                            aria-hidden="true"
                            className={`font-serif text-xs leading-none text-[#B9788B] shrink-0 ${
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
            </div>

            {/* Playful Dulzara stock-limit whisper (warm, flattering, never harsh) */}
            {stockLimitFeedback && (
              <div
                key={`limit-note-${addedBurstKey}`}
                role="status"
                aria-live="polite"
                className="flex items-start gap-2 rounded-2xl bg-[#FFF6F9] border border-[#E8BFCB]/85 px-3 py-2 text-[11.5px] leading-snug text-[#6E3648] animate-dulzara-pop"
              >
                <span
                  aria-hidden="true"
                  className="font-serif text-xs text-[#B9788B] mt-0.5 shrink-0"
                >
                  ✦
                </span>
                <span>{stockLimitFeedback.message}</span>
              </div>
            )}

            {/* Quiet Secondary Row: WhatsApp Shade Help + Share Actions (below the Buy CTA) */}
            <div className="pt-2.5 border-t border-[#F7E5E9] flex flex-wrap items-center justify-between gap-2 text-xs">
              <button
                type="button"
                onClick={
                  hasShades
                    ? handleShadeAdvisoryWhatsApp
                    : handleDirectWhatsAppQuestion
                }
                className="text-[11.5px] font-medium text-[#7D6670] hover:text-[#382A30] transition-colors inline-flex items-center gap-1.5 cursor-pointer"
              >
                <MessageCircle className="w-3.5 h-3.5 text-[#25D366] shrink-0" />
                <span className="underline decoration-[#E8BFCB] underline-offset-4 hover:decoration-[#B9788B]">
                  {hasShades
                    ? '¿Dudas con tu tono? Te asesoramos'
                    : 'Consultar por WhatsApp'}
                </span>
              </button>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleCopyOrShare}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#FDF6F8] hover:bg-[#F7E5E9] border border-[#E8BFCB]/70 text-[#382A30] text-[11px] font-semibold transition-colors cursor-pointer"
                >
                  {linkCopied ? (
                    <>
                      <Check className="w-3 h-3 text-emerald-700" />
                      <span className="text-emerald-700">¡Copiado!</span>
                    </>
                  ) : (
                    <>
                      {typeof navigator !== 'undefined' && 'share' in navigator ? (
                        <Share2 className="w-3 h-3 text-[#B9788B]" />
                      ) : (
                        <Copy className="w-3 h-3 text-[#B9788B]" />
                      )}
                      <span>Compartir</span>
                    </>
                  )}
                </button>
                <a
                  href={shareWhatsAppHref}
                  target="_blank"
                  rel="noreferrer"
                  aria-label="Compartir producto por WhatsApp"
                  title="Compartir por WhatsApp"
                  className="inline-flex items-center justify-center w-7 h-7 rounded-full bg-[#25D366]/12 hover:bg-[#25D366]/20 border border-[#25D366]/35 text-[#128C7E] transition-colors"
                >
                  <MessageCircle className="w-3.5 h-3.5 text-[#25D366]" />
                </a>
              </div>
            </div>
          </div>

          {/* Description, Benefits, How to Use, Ingredients */}
          <div className="space-y-4 pt-1">
            <div className="space-y-1.5">
              <h2 className="text-base font-serif-brand font-semibold text-[#382A30]">
                Descripción del producto
              </h2>
              <p className="text-sm text-[#382A30]/80 leading-relaxed">
                {product.description || product.shortDescription}
              </p>
            </div>

            {product.benefits && product.benefits.length > 0 && (
              <div className="space-y-2 pt-2 border-t border-[#F7E5E9]">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-[#382A30]">
                  Beneficios destacados
                </h2>
                <ul className="space-y-1.5 text-xs sm:text-[13px] text-[#382A30]/80">
                  {product.benefits.map((benefit, idx) => (
                    <li key={idx} className="flex items-start gap-2">
                      <Sparkles className="w-3.5 h-3.5 text-[#B9788B] shrink-0 mt-0.5" />
                      <span>{benefit}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {(product.howToUse || product.ingredients) && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-[#F7E5E9]">
                {product.howToUse && (
                  <div className="p-3.5 rounded-2xl bg-[#FFFDF9] border border-[#E8BFCB]/45 space-y-1">
                    <h3 className="text-xs font-semibold text-[#382A30]">Modo de uso</h3>
                    <p className="text-xs text-[#382A30]/75 leading-relaxed">{product.howToUse}</p>
                  </div>
                )}
                {product.ingredients && (
                  <div className="p-3.5 rounded-2xl bg-[#FFFDF9] border border-[#E8BFCB]/45 space-y-1">
                    <h3 className="text-xs font-semibold text-[#382A30]">Ingredientes clave</h3>
                    <p className="text-xs text-[#382A30]/70 italic leading-relaxed">
                      {product.ingredients}
                    </p>
                  </div>
                )}
              </div>
            )}

            {/* Trust Strip */}
            <div className="p-4 bg-[#F7E5E9]/45 rounded-2xl border border-[#E8BFCB]/40 space-y-2 text-xs text-[#382A30]/85">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#B9788B] shrink-0" />
                <span>Productos 100% originales con garantía de frescura</span>
              </div>
              <div className="flex items-center gap-2">
                <Truck className="w-4 h-4 text-[#B9788B] shrink-0" />
                <span>
                  Domicilios en Barranquilla y Soledad · Envío gratis desde{' '}
                  <strong>{formatCOP(settings.freeShippingThreshold)}</strong>
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Same Brand Products Section (Internal Linking & Cross-Sell) */}
      {brand && sameBrandProducts.length > 0 && (
        <section className="space-y-5 pt-6 border-t border-[#E8BFCB]/45">
          <div className="flex items-end justify-between gap-3">
            <div>
              <span className="text-[11px] uppercase tracking-[0.12em] font-semibold text-[#B9788B]">
                Misma marca
              </span>
              <h2 className="text-xl sm:text-2xl font-serif-brand font-semibold text-[#382A30]">
                Más de {brand.name}
              </h2>
            </div>
            <a
              href={`/marcas/${getBrandSlug(brand)}`}
              onClick={(e) => handleLinkClick(e, () => onNavigateBrand(brand))}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#B9788B] hover:text-[#382A30] transition-colors shrink-0"
            >
              <span>Ver toda la marca</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </a>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-4">
            {sameBrandProducts.map((item) => (
              <ProductCard
                key={item.id}
                product={item}
                brandName={brand.name}
                onAddToCart={(p, shade) => onAddToCart(p, 1, shade)}
                onOpenProduct={onOpenProduct}
                onQuickView={onQuickView}
                isItemInCart={inCartProductIds.has(item.id)}
              />
            ))}
          </div>
        </section>
      )}

      {/* Related Category Products Section (Internal Linking & Discovery) */}
      {relatedProducts.length > 0 && (
        <section className="space-y-5 pt-6 border-t border-[#E8BFCB]/45">
          <div className="flex items-end justify-between gap-3">
            <div>
              <span className="text-[11px] uppercase tracking-[0.12em] font-semibold text-[#B9788B]">
                Recomendados para ti
              </span>
              <h2 className="text-xl sm:text-2xl font-serif-brand font-semibold text-[#382A30]">
                Productos relacionados en {product.category}
              </h2>
            </div>
            <a
              href={`/categorias/${categorySlug}`}
              onClick={(e) =>
                handleLinkClick(e, () => onNavigateCategory(product.category, null))
              }
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#B9788B] hover:text-[#382A30] transition-colors shrink-0"
            >
              <span>Ver {product.category}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </a>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-4">
            {relatedProducts.map((item) => {
              const itemBrand =
                item.isRecognizedBrand && item.brandId
                  ? brandsById.get(item.brandId)
                  : undefined;
              return (
                <ProductCard
                  key={item.id}
                  product={item}
                  brandName={itemBrand?.name}
                  onAddToCart={(p, shade) => onAddToCart(p, 1, shade)}
                  onOpenProduct={onOpenProduct}
                  onQuickView={onQuickView}
                  isItemInCart={inCartProductIds.has(item.id)}
                />
              );
            })}
          </div>
        </section>
      )}
    </article>
  );
};
