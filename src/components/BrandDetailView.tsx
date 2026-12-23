import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ChevronRight,
  CornerDownLeft,
  Search,
  Share2,
  Check,
  Sparkles,
  X,
} from 'lucide-react';
import {
  Brand,
  CatalogSortOption,
  CategoryItem,
  Product,
  SelectedShade,
  StoreSettings,
  OFFICIAL_CATEGORIES,
} from '../types/store';
import { getBrandSlug, CANONICAL_ORIGIN } from '../utils/seo';
import { buildBrandComparisonTable, buildBrandFaqs } from '../utils/seoAeoContent';
import {
  formatCOP,
  getSpanishWordVariants,
  matchesSearchQuery,
  normalizeSearchText,
} from '../utils/formatters';
import { ProductCard } from './ProductCard';
import { BrandLogoStage } from './BrandLogoCard';
import { CatalogFilterBar } from './CatalogFilterBar';
import {
  CatalogPaginationFooter,
  useProgressivePagination,
} from './CatalogPaginationFooter';
import { AeoFaqSection } from './AeoFaqSection';

interface BrandDetailViewProps {
  brand: Brand | null;
  hasLoadedBrands: boolean;
  customerProducts: Product[];
  categories?: CategoryItem[];
  settings?: StoreSettings;
  inCartProductIds: Set<string>;
  onAddToCart: (product: Product, selectedShade?: SelectedShade) => void;
  onQuickView: (product: Product) => void;
  onOpenProduct?: (product: Product) => void;
  onNavigateBrands: () => void;
  onNavigateHome: () => void;
}

export const BrandDetailView: React.FC<BrandDetailViewProps> = ({
  brand,
  hasLoadedBrands,
  customerProducts,
  categories = [],
  settings,
  inCartProductIds,
  onAddToCart,
  onQuickView,
  onOpenProduct,
  onNavigateBrands,
  onNavigateHome,
}) => {
  const [localSearch, setLocalSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [selectedSubcategory, setSelectedSubcategory] = useState<string | null>(null);
  const [minPrice, setMinPrice] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [isDiscountsActive, setIsDiscountsActive] = useState(false);
  const [sortBy, setSortBy] = useState<CatalogSortOption>('all');
  const [linkCopied, setLinkCopied] = useState(false);
  const [searchDropdownOpen, setSearchDropdownOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const copyTimerRef = useRef<number | null>(null);
  const searchContainerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Reset local filters when switching brands
  useEffect(() => {
    setLocalSearch('');
    setSearchDropdownOpen(false);
    setHighlightedIndex(-1);
    setSelectedCategory(null);
    setSelectedSubcategory(null);
    setMinPrice('');
    setMaxPrice('');
    setIsDiscountsActive(false);
    setSortBy('all');
  }, [brand?.id]);

  useEffect(() => {
    setSelectedSubcategory(null);
  }, [selectedCategory]);

  // Dismiss brand search dropdown on click outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        searchContainerRef.current &&
        !searchContainerRef.current.contains(event.target as Node)
      ) {
        setSearchDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    setHighlightedIndex(-1);
  }, [localSearch]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  // All purchasable catalog products belonging to this brand (same single source of truth)
  const allBrandProducts = useMemo(() => {
    if (!brand) return [];
    return customerProducts.filter((p) => p.isRecognizedBrand && p.brandId === brand.id);
  }, [brand, customerProducts]);

  const brandFaqs = useMemo(() => {
    if (!brand || allBrandProducts.length === 0) return [];
    return buildBrandFaqs({
      brand,
      products: allBrandProducts,
      settings,
    });
  }, [brand, allBrandProducts, settings]);

  const brandComparisonTable = useMemo(() => {
    if (!brand || allBrandProducts.length < 2) return null;
    return buildBrandComparisonTable(brand, allBrandProducts);
  }, [brand, allBrandProducts]);

  const brandCategories = useMemo(() => {
    const orderedNames =
      categories.length > 0 ? categories.map((c) => c.name) : OFFICIAL_CATEGORIES;
    const seen = new Set<string>();
    const list: string[] = [];
    for (const cat of orderedNames) {
      if (allBrandProducts.some((p) => p.category === cat)) {
        seen.add(cat.toLowerCase());
        list.push(cat);
      }
    }
    for (const p of allBrandProducts) {
      if (p.category && !seen.has(p.category.toLowerCase())) {
        seen.add(p.category.toLowerCase());
        list.push(p.category);
      }
    }
    return list;
  }, [categories, allBrandProducts]);

  const activeCategorySubcategories = useMemo(() => {
    if (!selectedCategory) return [];
    const matchedCat = categories.find(
      (c) => c.name.trim().toLowerCase() === selectedCategory.trim().toLowerCase()
    );
    if (!matchedCat || !matchedCat.subcategories) return [];
    return matchedCat.subcategories.filter((sub) =>
      allBrandProducts.some(
        (p) =>
          p.category.trim().toLowerCase() === selectedCategory.trim().toLowerCase() &&
          (p.subcategory || '').trim().toLowerCase() === sub.name.trim().toLowerCase()
      )
    );
  }, [selectedCategory, categories, allBrandProducts]);

  const handleToggleDiscounts = () => {
    setIsDiscountsActive((prev) => !prev);
  };

  // Live predictive autocomplete suggestions strictly scoped to this brand's products
  const normalizedLocalSearch = normalizeSearchText(localSearch);

  const { brandSuggestions, totalBrandMatches } = useMemo(() => {
    if (!normalizedLocalSearch || allBrandProducts.length === 0) {
      return { brandSuggestions: [], totalBrandMatches: 0 };
    }

    const matches = allBrandProducts.filter((product) => {
      const matchesShade =
        Array.isArray(product.shades) &&
        product.shades.some((s) => matchesSearchQuery(s.name, normalizedLocalSearch));
      return (
        matchesSearchQuery(product.name, normalizedLocalSearch) ||
        matchesSearchQuery(product.category || '', normalizedLocalSearch) ||
        matchesSearchQuery(product.subcategory || '', normalizedLocalSearch) ||
        matchesSearchQuery(product.shortDescription || '', normalizedLocalSearch) ||
        matchesSearchQuery(product.description || '', normalizedLocalSearch) ||
        matchesShade
      );
    });

    // Rank exact prefix matches on product name first (same relevance order as main Navbar search)
    matches.sort((a, b) => {
      const aNorm = normalizeSearchText(a.name);
      const bNorm = normalizeSearchText(b.name);
      const aStarts = aNorm.startsWith(normalizedLocalSearch);
      const bStarts = bNorm.startsWith(normalizedLocalSearch);
      if (aStarts && !bStarts) return -1;
      if (!aStarts && bStarts) return 1;
      return 0;
    });

    return {
      brandSuggestions: matches.slice(0, 5),
      totalBrandMatches: matches.length,
    };
  }, [normalizedLocalSearch, allBrandProducts]);

  const handleSelectSuggestedProduct = (product: Product) => {
    setSearchDropdownOpen(false);
    searchInputRef.current?.blur();
    if (onOpenProduct) {
      onOpenProduct(product);
    } else {
      onQuickView(product);
    }
  };

  const handleCommitBrandSearch = () => {
    setSearchDropdownOpen(false);
    searchInputRef.current?.blur();
    const gridEl = document.getElementById('grid-productos-marca');
    if (gridEl) {
      const y = gridEl.getBoundingClientRect().top + window.scrollY - 96;
      window.scrollTo({ top: Math.max(0, y), behavior: 'smooth' });
    }
  };

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      if (brandSuggestions.length > 0) {
        e.preventDefault();
        setHighlightedIndex((prev) => (prev + 1) % brandSuggestions.length);
        setSearchDropdownOpen(true);
      }
    } else if (e.key === 'ArrowUp') {
      if (brandSuggestions.length > 0) {
        e.preventDefault();
        setHighlightedIndex(
          (prev) => (prev - 1 + brandSuggestions.length) % brandSuggestions.length
        );
        setSearchDropdownOpen(true);
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (
        searchDropdownOpen &&
        highlightedIndex >= 0 &&
        brandSuggestions[highlightedIndex]
      ) {
        handleSelectSuggestedProduct(brandSuggestions[highlightedIndex]);
      } else {
        handleCommitBrandSearch();
      }
    } else if (e.key === 'Escape') {
      setSearchDropdownOpen(false);
      searchInputRef.current?.blur();
    }
  };

  const renderHighlightedText = (text: string, query: string) => {
    if (!query.trim()) return text;
    const normText = normalizeSearchText(text);
    const normQuery = normalizeSearchText(query);
    if (!normQuery) return text;

    const queryVariants = getSpanishWordVariants(normQuery);
    let bestIndex = -1;
    let matchLen = 0;

    for (const variant of [normQuery, ...queryVariants]) {
      const idx = normText.indexOf(variant);
      if (idx !== -1) {
        bestIndex = idx;
        matchLen = variant.length;
        break;
      }
    }

    if (bestIndex === -1 || matchLen === 0) {
      return text;
    }

    const before = text.slice(0, bestIndex);
    const match = text.slice(bestIndex, bestIndex + matchLen);
    const after = text.slice(bestIndex + matchLen);

    return (
      <>
        {before}
        <span className="text-[#A84B68] font-bold bg-[#F7ECEF] rounded px-0.5">
          {match}
        </span>
        {after}
      </>
    );
  };

  const filteredProducts = useMemo(() => {
    const q = localSearch.trim();
    const minVal = minPrice.trim() !== '' ? Number(minPrice) : null;
    const maxVal = maxPrice.trim() !== '' ? Number(maxPrice) : null;

    const list = allBrandProducts.filter((product) => {
      if (isDiscountsActive) {
        if (!(product.originalPrice && product.originalPrice > product.price)) {
          return false;
        }
      }
      if (selectedCategory && product.category !== selectedCategory) {
        return false;
      }
      if (
        selectedSubcategory &&
        (product.subcategory || '').trim().toLowerCase() !==
          selectedSubcategory.trim().toLowerCase()
      ) {
        return false;
      }
      if (minVal !== null && Number.isFinite(minVal) && product.price < minVal) {
        return false;
      }
      if (maxVal !== null && Number.isFinite(maxVal) && product.price > maxVal) {
        return false;
      }

      if (q) {
        const matchesShade =
          Array.isArray(product.shades) &&
          product.shades.some((s) => matchesSearchQuery(s.name, q));
        return (
          matchesSearchQuery(product.name, q) ||
          matchesSearchQuery(product.shortDescription || '', q) ||
          matchesSearchQuery(product.description || '', q) ||
          matchesSearchQuery(product.category || '', q) ||
          matchesSearchQuery(product.subcategory || '', q) ||
          matchesShade
        );
      }
      return true;
    });

    if (sortBy === 'price_asc') {
      return [...list].sort((a, b) => a.price - b.price);
    }
    if (sortBy === 'price_desc') {
      return [...list].sort((a, b) => b.price - a.price);
    }
    if (isDiscountsActive) {
      const getSavingsRatio = (p: Product) =>
        p.originalPrice && p.originalPrice > p.price
          ? (p.originalPrice - p.price) / p.originalPrice
          : 0;
      return [...list].sort((a, b) => {
        const diff = getSavingsRatio(b) - getSavingsRatio(a);
        if (Math.abs(diff) > 0.0001) return diff;
        return (b.isFeatured ? 1 : 0) - (a.isFeatured ? 1 : 0);
      });
    }
    return [...list].sort((a, b) => (b.isFeatured ? 1 : 0) - (a.isFeatured ? 1 : 0));
  }, [
    allBrandProducts,
    localSearch,
    selectedCategory,
    selectedSubcategory,
    minPrice,
    maxPrice,
    isDiscountsActive,
    sortBy,
  ]);

  const brandPaginationResetKey = [
    brand?.id || '',
    localSearch.trim().toLowerCase(),
    selectedCategory || '',
    selectedSubcategory || '',
    minPrice,
    maxPrice,
    isDiscountsActive ? '1' : '0',
    sortBy,
  ].join('|');

  const brandPagination = useProgressivePagination(
    filteredProducts.length,
    brandPaginationResetKey
  );

  const visibleBrandProducts = useMemo(
    () => filteredProducts.slice(0, brandPagination.visibleCount),
    [filteredProducts, brandPagination.visibleCount]
  );

  const resetAllBrandFilters = () => {
    setLocalSearch('');
    setSelectedCategory(null);
    setSelectedSubcategory(null);
    setMinPrice('');
    setMaxPrice('');
    setIsDiscountsActive(false);
    setSortBy('all');
  };

  const handleLinkClick = (
    e: React.MouseEvent<HTMLAnchorElement>,
    callback: () => void
  ) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
      return;
    }
    e.preventDefault();
    callback();
  };

  const handleShareBrand = async () => {
    if (!brand) return;
    const slug = getBrandSlug(brand);
    const shareUrl =
      typeof window !== 'undefined' && window.location.origin
        ? `${window.location.origin}/marcas/${slug}`
        : `${CANONICAL_ORIGIN}/marcas/${slug}`;

    try {
      if (navigator.share) {
        await navigator.share({
          title: `${brand.name} en Dulzara`,
          text: `Descubre los productos de ${brand.name} disponibles en Dulzara`,
          url: shareUrl,
        });
        return;
      }
    } catch {
      // Fallback to clipboard copy
    }

    try {
      await navigator.clipboard.writeText(shareUrl);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      setLinkCopied(true);
      copyTimerRef.current = window.setTimeout(() => {
        setLinkCopied(false);
        copyTimerRef.current = null;
      }, 2200);
    } catch {
      // Ignored
    }
  };

  // Loading state on cold direct URL reload before Firestore responds
  if (!brand && !hasLoadedBrands) {
    return (
      <section className="py-10 sm:py-14 max-w-7xl mx-auto px-3.5 sm:px-6 lg:px-8 space-y-8">
        <div className="h-4 w-48 rounded-full bg-[#F7ECEF] animate-pulse" />
        <div className="rounded-3xl bg-[#FFFDFB] border border-[#DEC0CA]/45 p-6 sm:p-8 flex flex-col sm:flex-row items-center gap-6 animate-pulse">
          <div className="w-28 h-28 rounded-2xl bg-[#F7ECEF]/80 shrink-0" />
          <div className="flex-1 space-y-3 w-full">
            <div className="h-7 w-56 rounded-full bg-[#F7ECEF]" />
            <div className="h-4 w-full max-w-md rounded-full bg-[#F7ECEF]/70" />
          </div>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
          {[1, 2, 3, 4, 5].map((i) => (
            <div
              key={i}
              className="aspect-[3/4] rounded-2xl bg-[#FFFDFB] border border-[#DEC0CA]/40 animate-pulse"
            />
          ))}
        </div>
      </section>
    );
  }

  // Brand not found (after Firestore loaded)
  if (!brand) {
    return (
      <section className="py-12 sm:py-16 max-w-3xl mx-auto px-4 text-center space-y-5">
        <div className="w-16 h-16 rounded-full bg-[#F7ECEF] flex items-center justify-center mx-auto text-[#A84B68]">
          <Sparkles className="w-7 h-7" />
        </div>
        <div className="space-y-2">
          <h1 className="text-2xl sm:text-3xl font-serif-brand font-semibold text-[#592B40]">
            No encontramos esta marca
          </h1>
          <p className="text-xs sm:text-sm text-[#7A4E63] max-w-md mx-auto">
            Es posible que el enlace haya cambiado o que la marca ya no esté activa en nuestro catálogo.
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          <a
            href="/marcas"
            onClick={(e) => handleLinkClick(e, onNavigateBrands)}
            className="btn-dulzara-primary inline-flex items-center justify-center min-h-[40px] px-5 py-2.5 text-xs sm:text-sm font-semibold leading-none rounded-full transition-all"
          >
            Ver todas las marcas
          </a>
          <a
            href="/"
            onClick={(e) => handleLinkClick(e, onNavigateHome)}
            className="btn-dulzara-secondary inline-flex items-center justify-center min-h-[40px] px-5 py-2.5 text-xs sm:text-sm font-semibold leading-none rounded-full transition-colors"
          >
            Ir al inicio
          </a>
        </div>
      </section>
    );
  }

  return (
    <section className="py-6 sm:py-10 lg:py-12 max-w-7xl mx-auto px-3.5 sm:px-6 lg:px-8 space-y-6 sm:space-y-8">
      {/* Breadcrumb & Back link */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav
          aria-label="Ruta de navegación"
          className="flex items-center flex-wrap gap-1.5 text-xs text-[#7A4E63]"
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
            href="/marcas"
            onClick={(e) => handleLinkClick(e, onNavigateBrands)}
            className="hover:text-[#A84B68] transition-colors"
          >
            Marcas
          </a>
          <ChevronRight className="w-3.5 h-3.5 text-[#DEC0CA]" aria-hidden="true" />
          <span className="text-[#592B40] font-medium" aria-current="page">
            {brand.name}
          </span>
        </nav>

        <a
          href="/marcas"
          onClick={(e) => handleLinkClick(e, onNavigateBrands)}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#A84B68] hover:text-[#8F3B56] transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Todas las marcas</span>
        </a>
      </div>

      {/* Brand Editorial Header Banner */}
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#FFFDFB] via-[#FCF8FA] to-[#FBF5F7] border border-[#DEC0CA]/55 p-5 sm:p-7 lg:p-9 shadow-[0_6px_24px_-12px_rgba(168,75,104,0.18)]">
        <div className="flex flex-col sm:flex-row items-center sm:items-center gap-5 sm:gap-7 lg:gap-9">
          {/* Brand Logo Frame */}
          <BrandLogoStage
            logoUrl={brand.logoUrl}
            brandName={brand.name}
            loading="eager"
            className="w-28 h-28 sm:w-32 sm:h-32 lg:w-36 lg:h-36 rounded-2xl border border-[#DEC0CA]/55 shadow-sm p-3.5 sm:p-4 shrink-0"
          />

          {/* Brand Copy & Share Action */}
          <div className="flex-1 min-w-0 text-center sm:text-left space-y-2.5">
            <div className="inline-flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#A84B68]">
              <span aria-hidden="true" className="w-4 h-[1.5px] bg-[#A84B68]/55 rounded-full" />
              <span>Colección Oficial</span>
              <span aria-hidden="true" className="text-[10px] font-serif">✦</span>
            </div>

            <h1 className="text-2xl sm:text-3xl lg:text-4xl font-serif-brand font-semibold text-[#592B40] leading-tight">
              {brand.name}
            </h1>

            <p className="text-xs sm:text-sm text-[#7A4E63] max-w-2xl leading-relaxed">
              {brand.description ||
                `Descubre nuestra selección de productos originales de ${brand.name} disponibles en Dulzara.`}
            </p>

            <div className="pt-1 flex flex-wrap items-center justify-center sm:justify-start gap-3 text-xs">
              <button
                type="button"
                onClick={handleShareBrand}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#A84B68] hover:text-[#8F3B56] transition-colors cursor-pointer"
              >
                {linkCopied ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-[#215B44]" />
                    <span className="text-[#215B44]">¡Enlace copiado!</span>
                  </>
                ) : (
                  <>
                    <Share2 className="w-3.5 h-3.5" />
                    <span>Compartir marca</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Brand Search + Category/Subcategory + Combinable Filter Bar */}
      {allBrandProducts.length > 0 && (
        <div className="space-y-4">
          {/* Search & Category Pills */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div ref={searchContainerRef} className="relative w-full md:w-80">
              <Search className="w-4 h-4 text-[#A84B68] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={searchInputRef}
                type="text"
                value={localSearch}
                onFocus={() => {
                  if (localSearch.trim().length > 0) {
                    setSearchDropdownOpen(true);
                  }
                }}
                onChange={(e) => {
                  const nextVal = e.target.value;
                  setLocalSearch(nextVal);
                  setSearchDropdownOpen(nextVal.trim().length > 0);
                }}
                onKeyDown={handleSearchKeyDown}
                placeholder={`Buscar en ${brand.name}...`}
                aria-label={`Buscar productos de ${brand.name}`}
                aria-expanded={searchDropdownOpen && normalizedLocalSearch.length > 0}
                aria-autocomplete="list"
                className="w-full pl-10 pr-8 py-2 text-xs sm:text-[13px] bg-[#FFFDFB] border border-[#DEC0CA]/60 focus:border-[#A84B68] rounded-xl focus:outline-none text-[#592B40] placeholder-[#7A4E63]/70 transition-all"
              />
              {localSearch && (
                <button
                  type="button"
                  onClick={() => {
                    setLocalSearch('');
                    setSearchDropdownOpen(false);
                    searchInputRef.current?.focus();
                  }}
                  aria-label="Limpiar búsqueda"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#7A4E63] hover:text-[#592B40] cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}

              {/* Brand-Scoped Live Predictive Search Dropdown */}
              {searchDropdownOpen && normalizedLocalSearch.length > 0 && (
                <div className="absolute left-0 right-0 sm:right-auto sm:w-96 max-w-full sm:max-w-[calc(100vw-2rem)] top-full mt-2 bg-[#FFFDFB]/98 backdrop-blur-md rounded-2xl shadow-2xl border border-[#DEC0CA]/60 overflow-hidden z-50 animate-in fade-in slide-in-from-top-2 duration-150">
                  {brandSuggestions.length > 0 ? (
                    <div>
                      <div className="px-3.5 py-2 bg-[#F7ECEF]/70 border-b border-[#DEC0CA]/40 flex items-center justify-between text-[11px] font-medium text-[#7A4E63]">
                        <span className="flex items-center gap-1.5 min-w-0 truncate">
                          <Sparkles className="w-3 h-3 text-[#A84B68] shrink-0" />
                          <span className="truncate">
                            En {brand.name} ({totalBrandMatches})
                          </span>
                        </span>
                        <span className="text-[10px] text-[#A84B68] hidden sm:inline-flex items-center gap-1 shrink-0 ml-2">
                          Presiona <CornerDownLeft className="w-2.5 h-2.5 inline" /> Enter para filtrar
                        </span>
                      </div>

                      <div className="divide-y divide-[#DEC0CA]/25 max-h-80 overflow-y-auto">
                        {brandSuggestions.map((item, idx) => (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => handleSelectSuggestedProduct(item)}
                            onMouseEnter={() => setHighlightedIndex(idx)}
                            className={`w-full text-left p-2.5 sm:p-3 flex items-center gap-3 transition-colors cursor-pointer group ${
                              highlightedIndex === idx
                                ? 'bg-[#F7ECEF]'
                                : 'hover:bg-[#FBF5F7]'
                            }`}
                          >
                            {/* Product Thumbnail with Elegant Fallback */}
                            <div className="w-11 h-11 rounded-xl bg-[#FBF5F7] overflow-hidden shrink-0 border border-[#DEC0CA]/45 flex items-center justify-center relative">
                              <span
                                aria-hidden="true"
                                className="absolute inset-0 flex items-center justify-center text-xs text-[#A84B68] font-serif select-none pointer-events-none"
                              >
                                ✦
                              </span>
                              {item.imageUrl ? (
                                <img
                                  src={item.imageUrl}
                                  alt={item.name}
                                  loading="lazy"
                                  decoding="async"
                                  referrerPolicy="no-referrer"
                                  className="relative z-10 w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                                  onError={(e) => {
                                    (e.currentTarget as HTMLElement).style.display = 'none';
                                  }}
                                />
                              ) : null}
                            </div>

                            {/* Product Meta & Price */}
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="text-[9px] font-semibold uppercase tracking-wider text-[#A84B68] truncate">
                                  {item.category}
                                  {item.subcategory ? ` › ${item.subcategory}` : ''}
                                </span>
                                {item.catalogAvailability !== 'available' &&
                                  item.stock <= 3 &&
                                  item.stock > 0 && (
                                    <span className="text-[9px] bg-[#F7ECEF] text-[#A84B68] border border-[#DEC0CA]/50 px-1 rounded-sm font-semibold shrink-0">
                                      ¡Últimas unidades!
                                    </span>
                                  )}
                              </div>
                              <h5 className="text-xs font-medium text-[#592B40] truncate group-hover:text-[#A84B68] transition-colors">
                                {renderHighlightedText(item.name, localSearch)}
                              </h5>
                              <div className="flex items-center gap-2 mt-0.5">
                                <span className="text-xs font-bold text-[#592B40] tabular-nums">
                                  {formatCOP(item.price)}
                                </span>
                                {item.originalPrice && item.originalPrice > item.price && (
                                  <span className="text-[10px] text-[#7A4E63]/75 line-through tabular-nums">
                                    {formatCOP(item.originalPrice)}
                                  </span>
                                )}
                              </div>
                            </div>

                            {/* Selection indicator icon */}
                            <div className="shrink-0 p-1 rounded-full text-[#A84B68]/65 group-hover:text-[#A84B68] group-hover:translate-x-0.5 transition-all">
                              <ArrowRight className="w-3.5 h-3.5" />
                            </div>
                          </button>
                        ))}
                      </div>

                      {/* View all matching brand results CTA */}
                      <button
                        type="button"
                        onClick={handleCommitBrandSearch}
                        className="w-full py-2.5 px-4 bg-[#F7ECEF]/75 hover:bg-[#F7ECEF] text-xs font-semibold text-[#A84B68] flex items-center justify-center gap-2 border-t border-[#DEC0CA]/45 transition-colors cursor-pointer"
                      >
                        <span className="truncate">
                          {totalBrandMatches === 1
                            ? `Ver 1 producto para "${localSearch.trim()}"`
                            : `Ver los ${totalBrandMatches} productos para "${localSearch.trim()}"`}
                        </span>
                        <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                      </button>
                    </div>
                  ) : (
                    <div className="p-5 text-center space-y-2">
                      <div className="w-10 h-10 rounded-full bg-[#F7ECEF] flex items-center justify-center mx-auto text-[#A84B68]">
                        <Search className="w-5 h-5" />
                      </div>
                      <p className="text-xs font-semibold text-[#592B40]">
                        No encontramos coincidencias en {brand.name} para "{localSearch.trim()}"
                      </p>
                      <p className="text-[11px] text-[#7A4E63] max-w-xs mx-auto">
                        Prueba con otra palabra clave o tono disponible de esta marca.
                      </p>
                    </div>
                  )}
                </div>
              )}
            </div>

            {brandCategories.length > 1 && (
              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-1 -my-1 px-0.5 -mx-0.5">
                <button
                  type="button"
                  onClick={() => setSelectedCategory(null)}
                  className={`inline-flex items-center justify-center px-3.5 py-2 rounded-full text-xs font-semibold leading-none border transition-colors whitespace-nowrap cursor-pointer ${
                    selectedCategory === null
                      ? 'bg-[#A84B68] text-white border-[#A84B68]'
                      : 'bg-[#F7ECEF] text-[#592B40] border-[#DEC0CA]/50 hover:border-[#A84B68]'
                  }`}
                >
                  Todo
                </button>
                {brandCategories.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setSelectedCategory(cat)}
                    className={`inline-flex items-center justify-center px-3.5 py-2 rounded-full text-xs font-semibold leading-none border transition-colors whitespace-nowrap cursor-pointer ${
                      selectedCategory === cat
                        ? 'bg-[#A84B68] text-white border-[#A84B68]'
                        : 'bg-[#F7ECEF] text-[#592B40] border-[#DEC0CA]/50 hover:border-[#A84B68]'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Subcategories if selected category has any */}
          {selectedCategory && activeCategorySubcategories.length > 0 && (
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-1 -my-1 px-0.5 -mx-0.5">
              <button
                type="button"
                onClick={() => setSelectedSubcategory(null)}
                className={`inline-flex items-center justify-center px-3 py-1.5 rounded-xl text-[11px] font-semibold leading-none border cursor-pointer whitespace-nowrap transition-colors ${
                  !selectedSubcategory
                    ? 'bg-[#A84B68] text-white border-[#A84B68]'
                    : 'bg-[#FFFDFB] text-[#7A4E63] border-[#DEC0CA]/50 hover:bg-[#F7ECEF] hover:text-[#592B40]'
                }`}
              >
                Todo en {selectedCategory}
              </button>
              {activeCategorySubcategories.map((sub) => {
                const active =
                  selectedSubcategory?.toLowerCase() === sub.name.toLowerCase();
                return (
                  <button
                    key={sub.id}
                    type="button"
                    onClick={() => setSelectedSubcategory(active ? null : sub.name)}
                    className={`inline-flex items-center justify-center px-3 py-1.5 rounded-xl text-[11px] font-medium leading-none border cursor-pointer whitespace-nowrap transition-colors ${
                      active
                        ? 'bg-[#F7ECEF] border-[#A84B68] text-[#592B40] font-semibold'
                        : 'bg-[#FFFDFB] border-[#DEC0CA]/50 text-[#7A4E63] hover:bg-[#F7ECEF] hover:text-[#592B40]'
                    }`}
                  >
                    {sub.name}
                  </button>
                );
              })}
            </div>
          )}

          {/* Combinable Filters: Filtrar Panel & Synchronized Sort */}
          <CatalogFilterBar
            brands={[]}
            selectedBrandId={null}
            onSelectBrand={() => {}}
            minPrice={minPrice}
            maxPrice={maxPrice}
            onChangeMinPrice={setMinPrice}
            onChangeMaxPrice={setMaxPrice}
            sortBy={sortBy}
            onChangeSortBy={setSortBy}
            hideBrandFilter={true}
            isDiscountsActive={isDiscountsActive}
            onToggleDiscounts={handleToggleDiscounts}
            activeSubcategoryLabel={selectedSubcategory}
            onClearSubcategory={() => setSelectedSubcategory(null)}
            onResetAllFilters={resetAllBrandFilters}
          />
        </div>
      )}

      {/* Brand Product Grid or Empty States */}
      {allBrandProducts.length === 0 ? (
        <div className="py-14 px-6 text-center bg-[#FFFDFB] rounded-3xl border border-[#DEC0CA]/55 space-y-3.5 shadow-2xs">
          <div className="w-14 h-14 rounded-full bg-[#F7ECEF] flex items-center justify-center mx-auto text-[#A84B68]">
            <Sparkles className="w-6 h-6" />
          </div>
          <h2 className="text-lg font-serif-brand font-semibold text-[#592B40]">
            Pronto tendremos nuevos productos de {brand.name}
          </h2>
          <p className="text-xs sm:text-sm text-[#7A4E63] max-w-md mx-auto">
            En este momento no hay referencias publicadas para esta marca. Puedes explorar otras marcas o el catálogo completo de Dulzara.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
            <a
              href="/marcas"
              onClick={(e) => handleLinkClick(e, onNavigateBrands)}
              className="btn-dulzara-primary inline-flex items-center justify-center min-h-[38px] px-5 py-2.5 text-xs font-semibold leading-none rounded-full transition-all"
            >
              Ver otras marcas
            </a>
            <a
              href="/"
              onClick={(e) => handleLinkClick(e, onNavigateHome)}
              className="btn-dulzara-secondary inline-flex items-center justify-center min-h-[38px] px-5 py-2.5 text-xs font-semibold leading-none rounded-full transition-colors"
            >
              Ir al catálogo general
            </a>
          </div>
        </div>
      ) : filteredProducts.length === 0 ? (
        <div className="py-12 px-6 text-center bg-[#FFFDFB] rounded-3xl border border-[#DEC0CA]/55 space-y-3">
          <h2 className="text-base font-serif-brand font-semibold text-[#592B40]">
            No encontramos productos de {brand.name} con ese filtro
          </h2>
          <p className="text-xs text-[#7A4E63]">
            Intenta limpiando los filtros o ajustando el rango de precio.
          </p>
          <button
            type="button"
            onClick={resetAllBrandFilters}
            className="btn-dulzara-primary inline-flex items-center justify-center min-h-[38px] px-5 py-2.5 rounded-full text-xs font-semibold leading-none transition-colors cursor-pointer"
          >
            Ver todos los productos de {brand.name}
          </button>
        </div>
      ) : (
        <div className="pb-2">
          <div
            id="grid-productos-marca"
            className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-3.5 md:gap-4 lg:gap-4 scroll-mt-24 animate-in fade-in slide-in-from-bottom-1 duration-300"
          >
            {visibleBrandProducts.map((product, index) => {
              const isNewlyRevealed =
                brandPagination.revealedBatchStart >= 0 &&
                index >= brandPagination.revealedBatchStart;
              const staggerDelayMs = isNewlyRevealed
                ? Math.min((index - brandPagination.revealedBatchStart) * 32, 320)
                : 0;
              return (
                <div
                  key={product.id}
                  className={isNewlyRevealed ? 'h-full animate-dulzara-batch-reveal' : 'h-full'}
                  style={
                    isNewlyRevealed
                      ? { animationDelay: `${staggerDelayMs}ms` }
                      : undefined
                  }
                >
                  <ProductCard
                    product={product}
                    brandName={brand.name}
                    onAddToCart={onAddToCart}
                    onQuickView={onQuickView}
                    onOpenProduct={onOpenProduct}
                    isItemInCart={inCartProductIds.has(product.id)}
                  />
                </div>
              );
            })}
          </div>

          <CatalogPaginationFooter
            visibleCount={visibleBrandProducts.length}
            totalCount={filteredProducts.length}
            pageStep={brandPagination.pageStep}
            remainingCount={brandPagination.remainingCount}
            nextBatchSize={brandPagination.nextBatchSize}
            progressPercent={brandPagination.progressPercent}
            onLoadMore={brandPagination.loadMore}
            scrollTopElementId="grid-productos-marca"
            scrollTopLabel={`Volver al inicio de ${brand.name}`}
          />
        </div>
      )}

      {brandFaqs.length > 0 && (
        <AeoFaqSection
          title={`Preguntas frecuentes sobre ${brand.name} en Dulzara`}
          subtitle="Disponibilidad real, precios en pesos colombianos y envíos desde Barranquilla."
          faqs={brandFaqs}
          comparisonTable={brandComparisonTable}
          className="!px-0 !py-4"
        />
      )}
    </section>
  );
};

