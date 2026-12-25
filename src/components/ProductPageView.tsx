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
import {
  buildApiWhatsAppShareUrl,
  CLUB_DULZARA_URL,
  type SemanticHubSlug,
} from '../utils/seoAeoContent';
import {
  trackClubDulzaraClick,
  trackWhatsappAdviceClick,
} from '../utils/analyticsEvents';
import { SwatchCircle } from './SwatchCircle';
import { ProductCard } from './ProductCard';
import { BrandLogoStage } from './BrandLogoCard';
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
  onNavigateHub?: (hubSlug: SemanticHubSlug, hashAnchor?: string) => void;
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
  onNavigateHub,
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
        <div className="h-4 w-56 rounded-full bg-[#F7ECEF] animate-pulse" />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 animate-pulse">
          <div className="lg:col-span-6 aspect-square rounded-3xl bg-[#F7ECEF]/70" />
          <div className="lg:col-span-6 space-y-4">
            <div className="h-8 w-3/4 rounded-full bg-[#F7ECEF]" />
            <div className="h-6 w-36 rounded-full bg-[#F7ECEF]/80" />
            <div className="h-24 w-full rounded-2xl bg-[#FBF5F7]" />
            <div className="h-12 w-full rounded-full bg-[#F7ECEF]" />
          </div>
        </div>
      </section>
    );
  }

  if (!product) {
    return (
      <section className="py-14 sm:py-20 max-w-3xl mx-auto px-4 text-center space-y-5">
        <div className="w-16 h-16 rounded-full bg-[#F7ECEF] border border-[#DEC0CA]/45 flex items-center justify-center mx-auto text-[#A84B68]">
          <Sparkles className="w-7 h-7" />
        </div>
        <div className="space-y-2">
          <h1 className="text-2xl sm:text-3xl font-serif-brand font-semibold text-[#592B40]">
            No encontramos este producto
          </h1>
          <p className="text-xs sm:text-sm text-[#7A4E63] max-w-md mx-auto">
            Es posible que el enlace haya cambiado o que la referencia ya no esté publicada en nuestro catálogo.
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          <a
            href="/catalogo"
            onClick={(e) => handleLinkClick(e, onNavigateCatalog)}
            className="btn-dulzara-primary inline-flex items-center justify-center min-h-[40px] px-5 py-2.5 text-xs sm:text-sm font-semibold leading-none rounded-full shadow-xs"
          >
            Explorar catálogo completo
          </a>
          <a
            href="/categorias"
            onClick={(e) => handleLinkClick(e, onNavigateCategories)}
            className="btn-dulzara-secondary inline-flex items-center justify-center min-h-[40px] px-5 py-2.5 text-xs sm:text-sm font-semibold leading-none rounded-full"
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

  const estimatedDulzipuntos = Math.floor((product.price * quantity) / 1000);

  const shareWhatsAppHref = buildApiWhatsAppShareUrl(
    `Mira este producto en Dulzara: ${product.name} (${formatCOP(product.price)}) ${productDirectUrl}`
  );

  const handleDirectWhatsAppQuestion = () => {
    trackWhatsappAdviceClick({
      item_category: product.category,
      cart_value_cop: product.price * quantity,
      source_location: 'product_page',
    });
    const shadeText =
      hasShades && selectedShade ? ` (${variantLabel}: ${selectedShade.name})` : '';
    const msg = `¡Hola, Dulzara! Me interesa el producto: *${product.name}*${shadeText} con precio de ${formatCOP(product.price)}.\nEnlace: ${productDirectUrl}\n¿Tienen disponibilidad y me pueden dar más información?`;
    window.open(createWhatsAppUrl(settings.whatsappNumber, msg), '_blank', 'noopener,noreferrer');
  };

  const handleShadeAdvisoryWhatsApp = () => {
    trackWhatsappAdviceClick({
      item_category: product.category,
      cart_value_cop: product.price * quantity,
      source_location: 'product_page_shade',
    });
    const msg = `¡Hola, Dulzara! Quiero comprar *${product.name}* (${productDirectUrl}) pero tengo dudas sobre cuál tono elegir, ¿me podrían asesorar?`;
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
          className="flex items-center justify-center flex-wrap gap-1.5 text-[11.5px] text-[#7A4E63]"
        >
          <a
            href="/"
            onClick={(e) => handleLinkClick(e, onNavigateHome)}
            className="hover:text-[#A84B68] transition-colors"
          >
            Inicio
          </a>
          <ChevronRight className="w-3.5 h-3.5 text-[#DEC0CA]" aria-hidden="true" />
          <a
            href="/categorias"
            onClick={(e) => handleLinkClick(e, onNavigateCategories)}
            className="hover:text-[#A84B68] transition-colors"
          >
            Categorías
          </a>
          <ChevronRight className="w-3.5 h-3.5 text-[#DEC0CA]" aria-hidden="true" />
          <a
            href={`/categorias/${categorySlug}`}
            onClick={(e) =>
              handleLinkClick(e, () => onNavigateCategory(product.category, null))
            }
            className={`hover:text-[#A84B68] transition-colors ${
              !(product.subcategory && subcategorySlug)
                ? 'text-[#592B40] font-semibold'
                : ''
            }`}
          >
            {product.category}
          </a>
          {product.subcategory && subcategorySlug && (
            <>
              <ChevronRight className="w-3.5 h-3.5 text-[#DEC0CA]" aria-hidden="true" />
              <a
                href={`/categorias/${categorySlug}/${subcategorySlug}`}
                onClick={(e) =>
                  handleLinkClick(e, () =>
                    onNavigateCategory(product.category, product.subcategory || null)
                  )
                }
                className="text-[#592B40] font-semibold hover:text-[#A84B68] transition-colors"
              >
                {product.subcategory}
              </a>
            </>
          )}
        </nav>

        <div className="w-full flex items-center justify-center gap-3 sm:gap-4">
          <span
            aria-hidden="true"
            className="h-px flex-1 max-w-[64px] sm:max-w-[120px] bg-gradient-to-r from-transparent to-[#DEC0CA]/65"
          />
          <a
            href={resolvedBackHref}
            onClick={(e) => handleLinkClick(e, resolvedBackHandler)}
            className="btn-dulzara-secondary group/back inline-flex items-center gap-2.5 pl-1.5 pr-4 py-1.5 rounded-full shadow-xs hover:shadow-md hover:-translate-y-0.5 active:translate-y-0 active:scale-[0.98]"
          >
            <span className="w-7 h-7 rounded-full bg-[#F7ECEF] group-hover/back:bg-[#A84B68] text-[#A84B68] group-hover/back:text-white inline-flex items-center justify-center transition-colors duration-250">
              <ArrowLeft className="w-3.5 h-3.5 transition-transform duration-250 group-hover/back:-translate-x-0.5" />
            </span>
            <span className="font-sans text-xs font-semibold text-[#592B40] tracking-[-0.01em] transition-colors">
              {resolvedBackLabel}
            </span>
            <span
              aria-hidden="true"
              className="font-serif text-[10px] leading-none text-[#DEC0CA] group-hover/back:text-[#A84B68] group-hover/back:rotate-45 transition-all duration-300"
            >
              ✦
            </span>
          </a>
          <span
            aria-hidden="true"
            className="h-px flex-1 max-w-[64px] sm:max-w-[120px] bg-gradient-to-l from-transparent to-[#DEC0CA]/65"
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
          className="uppercase tracking-[0.11em] font-semibold text-[#A84B68] hover:text-[#8F3B56] transition-colors"
        >
          {product.category}
        </a>
        {product.subcategory && subcategorySlug && (
          <>
            <span aria-hidden="true" className="text-[#DEC0CA]">›</span>
            <a
              href={`/categorias/${categorySlug}/${subcategorySlug}`}
              onClick={(e) =>
                handleLinkClick(e, () =>
                  onNavigateCategory(product.category, product.subcategory || null)
                )
              }
              className="uppercase tracking-[0.09em] font-medium text-[#7A4E63] hover:text-[#A84B68] transition-colors"
            >
              {product.subcategory}
            </a>
          </>
        )}
        {brand && (
          <>
            <span aria-hidden="true" className="text-[#DEC0CA]">·</span>
            <a
              href={`/marcas/${getBrandSlug(brand)}`}
              onClick={(e) => handleLinkClick(e, () => onNavigateBrand(brand))}
              className="inline-flex items-center justify-center gap-1.5 pl-1 pr-2.5 py-0.5 rounded-full bg-[#FFFDFB] border border-[#DEC0CA]/60 hover:border-[#A84B68] hover:bg-[#F7ECEF] text-[#592B40] font-semibold text-[11px] transition-colors"
            >
              {brand.logoUrl && (
                <BrandLogoStage
                  logoUrl={brand.logoUrl}
                  brandName={brand.name}
                  className="w-5 h-5 rounded-full border border-[#DEC0CA]/45 p-0.5 shrink-0"
                />
              )}
              <span className="leading-none">{brand.name}</span>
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
            <h1 className="text-2xl sm:text-3xl lg:text-4xl font-serif-brand font-semibold text-[#592B40] leading-tight">
              {product.name}
            </h1>

            <div className="flex flex-wrap items-center gap-2.5 pt-0.5">
              <span className={`text-2xl sm:text-3xl font-bold tabular-nums ${hasDiscount ? 'text-[#A84B68]' : 'text-[#592B40]'}`}>
                {formatCOP(product.price)}
              </span>
              {hasDiscount && (
                <>
                  <span className="text-base text-[#7A4E63]/75 line-through decoration-[#A84B68]/45 tabular-nums">
                    {formatCOP(product.originalPrice!)}
                  </span>
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#FBF5F7] border border-[#DEC0CA]/85 text-xs text-[#A84B68] shadow-2xs">
                    <span aria-hidden="true" className="font-serif text-[9.5px]">✦</span>
                    <span className="font-serif-brand italic font-medium text-[#592B40]">Ahorras</span>
                    <span className="font-sans font-bold tabular-nums">
                      {formatCOP(product.originalPrice! - product.price)}
                    </span>
                  </span>
                </>
              )}
            </div>

            {isOutOfStock && (
              <div className="mt-2 p-3 rounded-2xl border bg-[#FDF0F3] border-[#A6203F]/30 text-[#A6203F] text-xs space-y-0.5">
                <span className="font-semibold block">Agotado</span>
                <p className="text-[11.5px] text-[#7A4E63] leading-snug">
                  Consúltanos por WhatsApp para avisarte apenas regrese.
                </p>
              </div>
            )}
          </div>

          {/* Unified Purchase Card: Compact Shades Above + Inline Quantity & Prominent Buy CTA + Quiet Utilities Below */}
          <div className="p-3.5 sm:p-4.5 rounded-2xl bg-[#FFFDFB] border border-[#DEC0CA]/55 shadow-sm space-y-3.5">
            {hasShades && selectedShade && (
              <div className="space-y-2.5 pb-3 border-b border-[#DEC0CA]/35">
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                  <div className="flex flex-wrap items-center gap-1.5 text-xs sm:text-[13px] min-w-0">
                    <span className="text-[#7A4E63] font-medium">
                      {variantLabel}:
                    </span>
                    <strong className="text-[#592B40] font-semibold">
                      {selectedShade.name}
                    </strong>
                    <span aria-hidden="true" className="text-[#DEC0CA]">·</span>
                    <span className="text-[11.5px] text-[#7A4E63]">
                      {selectedShade.finish === 'glossy'
                        ? 'Gloss'
                        : selectedShade.finish === 'shimmer'
                        ? 'Perlado'
                        : 'Mate'}
                    </span>
                    {!isCatalogShadeAvailable(product, selectedShade) && (
                      <span className="text-[11px] font-medium text-[#A6203F] bg-[#FDF0F3] px-1.5 py-0.5 rounded-full italic">
                        Agotado
                      </span>
                    )}
                  </div>

                  {selectedShade.hint && (
                    <span className="text-[11px] text-[#7A4E63] font-medium truncate max-w-full">
                      <span className="text-[#A84B68] mr-1" aria-hidden="true">✦</span>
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

            {/* Inline Quantity Stepper + Dominant Dulzara Raspberry Add-to-Bag CTA */}
            <div className="flex items-stretch gap-2.5">
              <div
                aria-label="Cantidad"
                className="flex items-center border border-[#DEC0CA]/60 rounded-full overflow-hidden bg-[#FFFDFB] shrink-0"
              >
                <button
                  type="button"
                  onClick={() => setQuantity(Math.max(1, quantity - 1))}
                  disabled={quantity <= 1 || isOutOfStock}
                  aria-label="Disminuir cantidad"
                  className="px-3 sm:px-3.5 h-full inline-flex items-center justify-center text-sm font-semibold leading-none text-[#592B40] hover:bg-[#F7ECEF] disabled:opacity-35 transition-colors cursor-pointer"
                >
                  -
                </button>
                <span className="px-2 sm:px-2.5 inline-flex items-center justify-center text-xs sm:text-sm font-bold leading-none tabular-nums text-[#592B40] min-w-7 text-center">
                  {quantity}
                </span>
                <button
                  type="button"
                  onClick={() => setQuantity(Math.min(availableStock, quantity + 1))}
                  disabled={quantity >= availableStock || isOutOfStock}
                  aria-label="Aumentar cantidad"
                  className="px-3 sm:px-3.5 h-full inline-flex items-center justify-center text-sm font-semibold leading-none text-[#592B40] hover:bg-[#F7ECEF] disabled:opacity-35 transition-colors cursor-pointer"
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
                    ? 'bg-[#FDF0F3] text-[#A6203F]/75 border border-[#A6203F]/25 cursor-not-allowed'
                    : justAdded
                    ? 'bg-[#FBF5F7] border border-[#DEC0CA]/70 shadow-md active:scale-[0.975]'
                    : 'btn-dulzara-primary border border-white/25 hover:-translate-y-0.5 active:translate-y-0 active:scale-[0.985] animate-dulzara-cta-halo'
                }`}
              >
                {/* Smoothly crossfaded Blush-Pearl confirmation surface (avoids abrupt CSS gradient swap) */}
                {!isOutOfStock && (
                  <span
                    aria-hidden="true"
                    className={`pointer-events-none absolute inset-0 rounded-full bg-gradient-to-r from-[#F7ECEF] via-[#FBF5F7] to-[#F7ECEF] transition-opacity duration-500 ease-out ${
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
                    isOutOfStock ? 'text-[#A6203F]/75' : 'text-white'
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
                  <span className="whitespace-nowrap leading-none">
                    {isOutOfStock ? 'Agotado' : 'Agregar a la bolsa'}
                  </span>
                  {!isOutOfStock && (
                    <span className="hidden sm:inline-flex items-center pl-2 ml-0.5 border-l border-white/30 text-sm font-bold leading-none tabular-nums shrink-0">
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
                        <span className="w-6 h-6 sm:w-7 sm:h-7 rounded-full bg-gradient-to-br from-[#BC6480] to-[#A84B68] text-white flex items-center justify-center shrink-0 shadow-xs">
                          <Sparkles className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                        </span>
                        <span className="whitespace-nowrap leading-none text-[#592B40]">
                          {stockLimitFeedback.buttonLabel}
                        </span>
                      </span>
                    ) : (
                      <>
                        <span
                          key={`check-${addedBurstKey}`}
                          className={`w-6 h-6 sm:w-7 sm:h-7 rounded-full bg-[#215B44] text-white flex items-center justify-center shrink-0 shadow-xs ${
                            addedBurstKey > 0 ? 'animate-dulzara-check-pop' : ''
                          }`}
                        >
                          <Check className="w-3.5 h-3.5 sm:w-4 sm:h-4 stroke-[2.8]" />
                        </span>
                        <span className="whitespace-nowrap leading-none text-[#592B40]">
                          ¡En tu bolsa!
                        </span>
                        {addedBurstTaps >= 2 ? (
                          <span
                            key={`count-${addedBurstKey}`}
                            className="inline-flex items-center justify-center px-2 py-0.5 rounded-full bg-[#A84B68] text-white text-[11px] font-bold tabular-nums leading-none shadow-2xs shrink-0 animate-dulzara-count-pop"
                          >
                            +{addedBurstUnits}
                          </span>
                        ) : (
                          <span
                            key={`star-${addedBurstKey}`}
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
            </div>

            {/* Playful Dulzara stock-limit whisper (warm, flattering, never harsh) */}
            {stockLimitFeedback ? (
              <div
                key={`limit-note-${addedBurstKey}`}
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
            ) : !isOutOfStock &&
              availableStock > 0 &&
              availableStock < 999 &&
              (availableStock === 1 || quantity >= availableStock) ? (
              <p className="text-[11.5px] text-[#A84B68] font-medium flex items-center gap-1.5">
                <span aria-hidden="true" className="font-serif text-xs">
                  ✦
                </span>
                <span>
                  {availableStock === 1
                    ? 'Última unidad disponible'
                    : `Máximo ${availableStock} unidades disponibles`}
                </span>
              </p>
            ) : null}

            {/* Quiet Secondary Row: WhatsApp Shade Help + Share Actions (below the Buy CTA) */}
            <div className="pt-2.5 border-t border-[#DEC0CA]/35 flex flex-wrap items-center justify-between gap-2 text-xs">
              <button
                type="button"
                onClick={
                  hasShades
                    ? handleShadeAdvisoryWhatsApp
                    : handleDirectWhatsAppQuestion
                }
                className="text-[11.5px] font-medium text-[#7A4E63] hover:text-[#592B40] transition-colors inline-flex items-center gap-1.5 cursor-pointer"
              >
                <MessageCircle className="w-3.5 h-3.5 text-[#215B44] shrink-0" />
                <span className="underline decoration-[#DEC0CA] underline-offset-4 hover:decoration-[#A84B68]">
                  {hasShades
                    ? '¿Dudas con tu tono? Te asesoramos por WhatsApp ♡'
                    : 'Consultar por WhatsApp ♡'}
                </span>
              </button>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleCopyOrShare}
                  className="inline-flex items-center justify-center gap-1.5 h-7 px-2.5 rounded-full bg-[#F7ECEF] hover:bg-[#E6C1CC]/45 border border-[#DEC0CA]/55 text-[#592B40] text-[11px] font-semibold transition-colors cursor-pointer"
                >
                  {linkCopied ? (
                    <>
                      <Check className="w-3 h-3 text-[#215B44] shrink-0" />
                      <span className="text-[#215B44] leading-none">¡Copiado!</span>
                    </>
                  ) : (
                    <>
                      {typeof navigator !== 'undefined' && 'share' in navigator ? (
                        <Share2 className="w-3 h-3 text-[#A84B68] shrink-0" />
                      ) : (
                        <Copy className="w-3 h-3 text-[#A84B68] shrink-0" />
                      )}
                      <span className="leading-none">Compartir</span>
                    </>
                  )}
                </button>
                <a
                  href={shareWhatsAppHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Compartir producto por WhatsApp"
                  title="Compartir por WhatsApp"
                  className="inline-flex items-center justify-center w-7 h-7 rounded-full bg-[#E8F3EC] hover:bg-[#215B44] border border-[#215B44]/30 text-[#215B44] hover:text-white transition-colors"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                </a>
              </div>
            </div>

            {estimatedDulzipuntos > 0 && (
              <div className="pt-2 border-t border-[#DEC0CA]/30 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#7A4E63]">
                <span>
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
                        source_location: 'product_page',
                      })
                    }
                    className="font-semibold text-[#A84B68] underline decoration-[#DEC0CA] underline-offset-2 hover:text-[#8F3B56]"
                  >
                    Club Dulzara ♡
                  </a>
                </span>
              </div>
            )}
          </div>

          {/* Description, Benefits, How to Use, Ingredients */}
          <div className="space-y-4 pt-1">
            <div className="space-y-1.5">
              <h2 className="text-base font-serif-brand font-semibold text-[#592B40]">
                Descripción del producto
              </h2>
              <p className="text-sm text-[#7A4E63] leading-relaxed">
                {product.description || product.shortDescription}
              </p>
            </div>

            {product.benefits && product.benefits.length > 0 && (
              <div className="space-y-2 pt-2 border-t border-[#DEC0CA]/35">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-[#592B40]">
                  Beneficios destacados
                </h2>
                <ul className="space-y-1.5 text-xs sm:text-[13px] text-[#7A4E63]">
                  {product.benefits.map((benefit, idx) => (
                    <li key={idx} className="flex items-start gap-2">
                      <Sparkles className="w-3.5 h-3.5 text-[#A84B68] shrink-0 mt-0.5" />
                      <span>{benefit}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {(product.howToUse || product.ingredients) && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-[#DEC0CA]/35">
                {product.howToUse && (
                  <div className="p-3.5 rounded-2xl bg-[#FFFDFB] border border-[#DEC0CA]/45 space-y-1">
                    <h3 className="text-xs font-semibold text-[#592B40]">Modo de uso</h3>
                    <p className="text-xs text-[#7A4E63] leading-relaxed">{product.howToUse}</p>
                  </div>
                )}
                {product.ingredients && (
                  <div className="p-3.5 rounded-2xl bg-[#FFFDFB] border border-[#DEC0CA]/45 space-y-1">
                    <h3 className="text-xs font-semibold text-[#592B40]">Ingredientes clave</h3>
                    <p className="text-xs text-[#7A4E63] italic leading-relaxed">
                      {product.ingredients}
                    </p>
                  </div>
                )}
              </div>
            )}

            {/* Compact Trust Block (Originality, Gift Packaging, Shipping, Return Policy) */}
            <div className="p-4 bg-[#FBF5F7] rounded-2xl border border-[#DEC0CA]/45 space-y-2 text-xs text-[#592B40]">
              <div className="flex items-start gap-2">
                <ShieldCheck className="w-4 h-4 text-[#A84B68] shrink-0 mt-0.5" />
                <span>
                  <strong>100% original con lote verificable</strong> y sellado de origen · Empaque de regalo perfumado en cada pedido.
                </span>
              </div>
              <div className="flex items-start gap-2">
                <Truck className="w-4 h-4 text-[#A84B68] shrink-0 mt-0.5" />
                <span>
                  Domicilios en Barranquilla y Soledad · Envío gratis desde{' '}
                  <strong className="text-[#A84B68]">{formatCOP(settings.freeShippingThreshold)}</strong> · Envíos a toda Colombia.
                </span>
              </div>
              <div className="pt-1.5 border-t border-[#DEC0CA]/35 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#7A4E63]">
                <span>Cuidamos la higiene cosmética y tus garantías legales.</span>
                <a
                  href="/maquillaje-original-invima-colombia#politica-de-cambios"
                  onClick={(e) => {
                    if (!onNavigateHub) return;
                    handleLinkClick(e, () =>
                      onNavigateHub('maquillaje-original-invima-colombia', 'politica-de-cambios')
                    );
                  }}
                  className="font-semibold text-[#A84B68] underline decoration-[#DEC0CA] underline-offset-2 hover:text-[#8F3B56]"
                >
                  Ver política de cambios y garantías
                </a>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Same Brand Products Section (Internal Linking & Cross-Sell) */}
      {brand && sameBrandProducts.length > 0 && (
        <section className="space-y-5 pt-6 border-t border-[#DEC0CA]/45">
          <div className="flex items-end justify-between gap-3">
            <div>
              <span className="text-[11px] uppercase tracking-[0.12em] font-semibold text-[#A84B68]">
                Misma marca
              </span>
              <h2 className="text-xl sm:text-2xl font-serif-brand font-semibold text-[#592B40]">
                Más de {brand.name}
              </h2>
            </div>
            <a
              href={`/marcas/${getBrandSlug(brand)}`}
              onClick={(e) => handleLinkClick(e, () => onNavigateBrand(brand))}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#A84B68] hover:text-[#8F3B56] transition-colors shrink-0"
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
        <section className="space-y-5 pt-6 border-t border-[#DEC0CA]/45">
          <div className="flex items-end justify-between gap-3">
            <div>
              <span className="text-[11px] uppercase tracking-[0.12em] font-semibold text-[#A84B68]">
                Recomendados para ti
              </span>
              <h2 className="text-xl sm:text-2xl font-serif-brand font-semibold text-[#592B40]">
                Productos relacionados en {product.category}
              </h2>
            </div>
            <a
              href={`/categorias/${categorySlug}`}
              onClick={(e) =>
                handleLinkClick(e, () => onNavigateCategory(product.category, null))
              }
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#A84B68] hover:text-[#8F3B56] transition-colors shrink-0"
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
