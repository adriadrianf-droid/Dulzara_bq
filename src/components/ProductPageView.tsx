import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ChevronLeft,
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
import { BeautyImage } from './BeautyImage';
import { SwatchCircle } from './SwatchCircle';
import { ProductCard } from './ProductCard';

interface ProductPageViewProps {
  product: Product | null;
  hasLoadedCatalog: boolean;
  brand: Brand | null;
  brandsById: Map<string, Brand>;
  categories: CategoryItem[];
  customerProducts: Product[];
  inCartProductIds: Set<string>;
  settings: StoreSettings;
  onAddToCart: (product: Product, quantity: number, selectedShade?: SelectedShade) => void;
  onOpenProduct: (product: Product) => void;
  onQuickView: (product: Product) => void;
  onNavigateHome: () => void;
  onNavigateCatalog: () => void;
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
  onNavigateCategories,
  onNavigateCategory,
  onNavigateBrand,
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
    return () => {
      if (addedTimerRef.current !== null) window.clearTimeout(addedTimerRef.current);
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

  const galleryPhotos = useMemo(() => {
    if (!product) return [];
    const urls: string[] = [];
    const seen = new Set<string>();
    const pushUrl = (url?: string) => {
      const trimmed = String(url || '').trim();
      if (trimmed && !seen.has(trimmed)) {
        seen.add(trimmed);
        urls.push(trimmed);
      }
    };
    pushUrl(product.imageUrl);
    if (Array.isArray(product.galleryImages)) {
      for (const extra of product.galleryImages) pushUrl(extra);
    }
    if (selectedShade?.imageUrl) pushUrl(selectedShade.imageUrl);
    return urls;
  }, [product, selectedShade?.imageUrl]);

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

  const safePhotoIndex =
    activePhotoIndex >= 0 && activePhotoIndex < galleryPhotos.length ? activePhotoIndex : 0;
  const displayImageUrl = galleryPhotos[safePhotoIndex] || product.imageUrl;

  const hasDiscount = Boolean(product.originalPrice) && product.originalPrice! > product.price;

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
    if (addedTimerRef.current !== null) window.clearTimeout(addedTimerRef.current);
    setJustAdded(true);
    addedTimerRef.current = window.setTimeout(() => {
      setJustAdded(false);
      addedTimerRef.current = null;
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
    window.open(createWhatsAppUrl(settings.whatsappNumber, msg), '_blank');
  };

  const handleShadeAdvisoryWhatsApp = () => {
    const msg = `¡Hola Dulzara! Quiero comprar el producto *${product.name}* (${productDirectUrl}) pero tengo dudas sobre cuál tono elegir, ¿me podrían asesorar?`;
    window.open(createWhatsAppUrl(settings.whatsappNumber, msg), '_blank');
  };

  return (
    <article className="py-6 sm:py-10 lg:py-12 max-w-7xl mx-auto px-3.5 sm:px-6 lg:px-8 space-y-10 sm:space-y-14">
      {/* Breadcrumbs & Back link */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav
          aria-label="Ruta de navegación"
          className="flex items-center flex-wrap gap-1.5 text-xs text-[#382A30]/60"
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
            className="hover:text-[#B9788B] transition-colors"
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
                className="hover:text-[#B9788B] transition-colors"
              >
                {product.subcategory}
              </a>
            </>
          )}
          <ChevronRight className="w-3.5 h-3.5 text-[#E8BFCB]" aria-hidden="true" />
          <span className="text-[#382A30] font-medium truncate max-w-[200px] sm:max-w-xs" aria-current="page">
            {product.name}
          </span>
        </nav>

        <a
          href="/catalogo"
          onClick={(e) => handleLinkClick(e, onNavigateCatalog)}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#B9788B] hover:text-[#382A30] transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Volver al catálogo</span>
        </a>
      </div>

      {/* Main Product Showcase (Sticky Gallery Left + Contiguous Purchase Module Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-7 lg:gap-10 items-start">
        {/* Left: Multi-Photo Gallery */}
        <div className="lg:col-span-6 lg:sticky lg:top-24 space-y-3">
          <div className="relative aspect-[4/4] sm:aspect-square w-full rounded-3xl overflow-hidden border border-[#E8BFCB]/55 bg-[#F7E5E9]/25 shadow-xs">
            <BeautyImage
              src={displayImageUrl}
              alt={selectedShade ? `${product.name} - ${selectedShade.name}` : product.name}
              category={product.category}
              priority={true}
              className="w-full h-full object-cover"
            />
            {hasDiscount && (
              <div className="bg-[#B9788B]/95 backdrop-blur-xs text-white text-xs font-semibold px-3 py-1 rounded-full shadow-sm absolute top-3.5 left-3.5 z-10 tracking-wide">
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
                  className="absolute left-3 top-1/2 -translate-y-1/2 z-10 p-2 rounded-full bg-white/92 hover:bg-white text-[#382A30] shadow-sm border border-[#E8BFCB]/65 cursor-pointer transition-colors"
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
                  className="absolute right-3 top-1/2 -translate-y-1/2 z-10 p-2 rounded-full bg-white/92 hover:bg-white text-[#382A30] shadow-sm border border-[#E8BFCB]/65 cursor-pointer transition-colors"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
                <span className="absolute bottom-3 right-3 z-10 px-2.5 py-0.5 rounded-full bg-[#382A30]/75 text-white text-[11px] font-semibold tabular-nums">
                  {safePhotoIndex + 1} / {galleryPhotos.length}
                </span>
              </>
            )}
          </div>

          {galleryPhotos.length > 1 && (
            <div className="flex items-center gap-2.5 overflow-x-auto no-scrollbar pb-1">
              {galleryPhotos.map((photoUrl, idx) => (
                <button
                  key={`${photoUrl.slice(0, 32)}-${idx}`}
                  type="button"
                  onClick={() => setActivePhotoIndex(idx)}
                  aria-label={`Ver foto ${idx + 1} de ${product.name}`}
                  className={`w-16 h-16 sm:w-20 sm:h-20 rounded-2xl overflow-hidden border-2 shrink-0 transition-all cursor-pointer ${
                    idx === safePhotoIndex
                      ? 'border-[#B9788B] ring-2 ring-[#E8BFCB]/60'
                      : 'border-[#F0D9E0] opacity-75 hover:opacity-100'
                  }`}
                >
                  <img
                    src={photoUrl}
                    alt={`${product.name} vista ${idx + 1}`}
                    loading="lazy"
                    decoding="async"
                    className="w-full h-full object-cover"
                  />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Right: Contiguous Purchase Module */}
        <div className="lg:col-span-6 space-y-5">
          {/* Category + Brand Header */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <a
                href={`/categorias/${categorySlug}`}
                onClick={(e) =>
                  handleLinkClick(e, () => onNavigateCategory(product.category, null))
                }
                className="uppercase tracking-[0.1em] font-semibold text-[#B9788B] hover:text-[#382A30] transition-colors"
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
                    className="uppercase tracking-[0.08em] font-medium text-[#7D6670] hover:text-[#B9788B] transition-colors"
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
                        className="w-4 h-4 object-contain shrink-0"
                      />
                    )}
                    <span>{brand.name}</span>
                  </a>
                </>
              )}
            </div>

            <h1 className="text-2xl sm:text-3xl lg:text-4xl font-serif-brand font-semibold text-[#382A30] leading-tight">
              {product.name}
            </h1>

            <div className="flex flex-wrap items-baseline gap-2.5 pt-1">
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
              <div className="mt-2 p-3.5 rounded-2xl border bg-slate-50 border-slate-200 text-slate-700 text-xs space-y-0.5">
                <span className="font-semibold block">Agotado</span>
                <p className="text-[11.5px] opacity-85 leading-snug">
                  Consúltanos por WhatsApp para avisarte apenas regrese.
                </p>
              </div>
            )}
          </div>

          {/* Shade / Variant Selector */}
          {hasShades && selectedShade && (
            <div className="p-4 sm:p-5 rounded-2xl bg-white border border-[#E8BFCB]/70 space-y-3.5 shadow-2xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs sm:text-[13px]">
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

              <div className="flex items-center flex-wrap gap-3">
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

              <div className="pt-2.5 border-t border-[#E8BFCB]/40 flex flex-wrap items-center justify-between gap-2 text-xs text-[#382A30]/75">
                <div className="inline-flex items-center gap-1.5">
                  <span
                    className="w-2.5 h-2.5 rounded-full border border-[#382A30]/15 shrink-0"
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

                <button
                  type="button"
                  onClick={handleShadeAdvisoryWhatsApp}
                  className="text-xs font-medium text-[#B9788B] hover:text-[#382A30] transition-colors inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <MessageCircle className="w-3.5 h-3.5 text-[#25D366]" />
                  <span className="underline decoration-[#E8BFCB] underline-offset-4">
                    ¿Dudas con tu tono? Te asesoramos
                  </span>
                </button>
              </div>
            </div>
          )}

          {/* Quantity & Primary Purchase Actions */}
          <div className="p-4 sm:p-5 rounded-2xl bg-white border border-[#E8BFCB]/60 space-y-4 shadow-2xs">
            <div className="flex items-center justify-between gap-4">
              <span className="text-xs font-semibold text-[#382A30]">Cantidad:</span>
              <div className="flex items-center border border-[#E8BFCB] rounded-xl overflow-hidden bg-[#FFFDF9]">
                <button
                  type="button"
                  onClick={() => setQuantity(Math.max(1, quantity - 1))}
                  disabled={quantity <= 1 || isOutOfStock}
                  aria-label="Disminuir cantidad"
                  className="px-3.5 py-2 text-sm text-[#382A30] hover:bg-[#F7E5E9] disabled:opacity-40 transition-colors cursor-pointer"
                >
                  -
                </button>
                <span className="px-4 py-2 text-xs font-bold tabular-nums text-[#382A30] min-w-10 text-center">
                  {quantity}
                </span>
                <button
                  type="button"
                  onClick={() => setQuantity(Math.min(availableStock, quantity + 1))}
                  disabled={quantity >= availableStock || isOutOfStock}
                  aria-label="Aumentar cantidad"
                  className="px-3.5 py-2 text-sm text-[#382A30] hover:bg-[#F7E5E9] disabled:opacity-40 transition-colors cursor-pointer"
                >
                  +
                </button>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-3">
              <button
                type="button"
                onClick={handleAdd}
                disabled={isOutOfStock}
                className={`flex-1 py-3.5 px-6 rounded-full font-semibold text-sm transition-all flex items-center justify-center gap-2 cursor-pointer ${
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
                    <span>¡Agregado a tu bolsa!</span>
                  </>
                ) : (
                  <>
                    <ShoppingBag className="w-4 h-4" />
                    <span>
                      {isOutOfStock
                        ? 'Temporalmente agotado'
                        : hasShades && selectedShade
                        ? `Agregar ${selectedShade.name} ${quantity > 1 ? `(${quantity})` : ''} ✦`
                        : `Agregar ${quantity > 1 ? `(${quantity})` : ''} a la bolsa`}
                    </span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={handleDirectWhatsAppQuestion}
                className="py-3.5 px-5 rounded-full border border-[#25D366] text-[#128C7E] hover:bg-[#25D366]/10 text-xs sm:text-sm font-semibold transition-colors flex items-center justify-center gap-2 cursor-pointer"
              >
                <MessageCircle className="w-4 h-4 text-[#25D366]" />
                <span>Pedir por WhatsApp</span>
              </button>
            </div>

            {/* Share Bar */}
            <div className="pt-3 border-t border-[#F7E5E9] flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-[#382A30]/65 font-medium">Compartir producto:</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopyOrShare}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#FDF6F8] hover:bg-[#F7E5E9] border border-[#E8BFCB]/70 text-[#382A30] text-[11px] font-semibold transition-colors cursor-pointer"
                >
                  {linkCopied ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-700" />
                      <span className="text-emerald-700">¡Enlace copiado!</span>
                    </>
                  ) : (
                    <>
                      {typeof navigator !== 'undefined' && 'share' in navigator ? (
                        <Share2 className="w-3.5 h-3.5 text-[#B9788B]" />
                      ) : (
                        <Copy className="w-3.5 h-3.5 text-[#B9788B]" />
                      )}
                      <span>Copiar enlace</span>
                    </>
                  )}
                </button>
                <a
                  href={shareWhatsAppHref}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#25D366]/12 hover:bg-[#25D366]/20 border border-[#25D366]/35 text-[#128C7E] text-[11px] font-semibold transition-colors"
                >
                  <MessageCircle className="w-3.5 h-3.5 text-[#25D366]" />
                  <span>WhatsApp</span>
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
