import React, { useState, useRef, useEffect, useMemo } from 'react';
import {
  ShoppingBag,
  Search,
  ShieldCheck,
  X,
  ArrowRight,
  Sparkles,
  TrendingUp,
  CornerDownLeft,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  LayoutGrid,
  Tag,
  Layers,
} from 'lucide-react';
import {
  formatCOP,
  normalizeSearchText,
  matchesSearchQuery,
  getSpanishWordVariants,
} from '../utils/formatters';
import { Product, Brand, CategoryItem, OFFICIAL_CATEGORIES } from '../types/store';
import { StoreView, getBrandSlug, getCategorySlug, getSubcategorySlug } from '../utils/seo';
import { isCatalogProductAvailable } from '../utils/availability';
import { BrandLogoCard } from './BrandLogoCard';

interface NavbarProps {
  cartCount: number;
  cartSubtotal: number;
  onOpenCart: () => void;
  onOpenAdmin: () => void;
  isAdminLoggedIn: boolean;
  onNavigateCategory: (category: string | null, subcategory?: string | null) => void;
  onNavigateHome?: () => void;
  onNavigateCatalog?: () => void;
  onNavigateCategories?: () => void;
  activeCategory: string | null;
  categories?: CategoryItem[];
  activeView?: StoreView;
  onNavigateBrands?: () => void;
  onSelectBrand?: (brand: Brand) => void;
  brands?: Brand[];
  onSearchChange: (query: string) => void;
  searchQuery: string;
  products?: Product[];
  onSelectProduct?: (product: Product) => void;
  onSearchSubmit?: (query: string) => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  cartCount,
  cartSubtotal,
  onOpenCart,
  onOpenAdmin,
  isAdminLoggedIn,
  onNavigateCategory,
  onNavigateHome,
  onNavigateCatalog,
  onNavigateCategories,
  activeCategory,
  categories = [],
  activeView = 'home',
  onNavigateBrands,
  onSelectBrand,
  brands = [],
  onSearchChange,
  searchQuery,
  products = [],
  onSelectProduct,
  onSearchSubmit,
}) => {
  const [showSearchInput, setShowSearchInput] = useState(false);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [mobileMenuLevel, setMobileMenuLevel] = useState<'root' | 'categories' | 'brands'>('root');
  const [expandedMobileCat, setExpandedMobileCat] = useState<string | null>(null);

  const searchContainerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const closeMobileMenu = () => {
    setMobileMenuOpen(false);
    setMobileMenuLevel('root');
    setExpandedMobileCat(null);
  };

  // Filtered predictive suggestions with diacritics, casing, and plural tolerance
  const normalizedQuery = normalizeSearchText(searchQuery);

  const brandById = useMemo(() => {
    const map = new Map<string, Brand>();
    for (const b of brands) {
      map.set(b.id, b);
    }
    return map;
  }, [brands]);

  const matchingBrands = useMemo(() => {
    if (!normalizedQuery || brands.length === 0) return [];
    return brands.filter((b) => matchesSearchQuery(b.name, normalizedQuery)).slice(0, 3);
  }, [normalizedQuery, brands]);

  const { suggestions, totalMatches } = useMemo(() => {
    if (!normalizedQuery || products.length === 0) {
      return { suggestions: [], totalMatches: 0 };
    }
    const matches = products.filter((p) => {
      const linkedBrand =
        p.isRecognizedBrand && p.brandId ? brandById.get(p.brandId) : undefined;
      const matchesShade =
        Array.isArray(p.shades) &&
        p.shades.some((s) => matchesSearchQuery(s.name, normalizedQuery));
      return (
        matchesSearchQuery(p.name, normalizedQuery) ||
        matchesSearchQuery(p.category || '', normalizedQuery) ||
        matchesSearchQuery(p.subcategory || '', normalizedQuery) ||
        matchesSearchQuery(p.description || '', normalizedQuery) ||
        matchesSearchQuery(p.shortDescription || '', normalizedQuery) ||
        (linkedBrand ? matchesSearchQuery(linkedBrand.name, normalizedQuery) : false) ||
        matchesShade
      );
    });

    // Rank: exact prefix in normalized name first, then contains, then others
    matches.sort((a, b) => {
      const aNorm = normalizeSearchText(a.name);
      const bNorm = normalizeSearchText(b.name);
      const aStarts = aNorm.startsWith(normalizedQuery);
      const bStarts = bNorm.startsWith(normalizedQuery);
      if (aStarts && !bStarts) return -1;
      if (!aStarts && bStarts) return 1;
      return 0;
    });

    return {
      suggestions: matches.slice(0, 5),
      totalMatches: matches.length,
    };
  }, [normalizedQuery, products, brandById]);

  // Click outside listener to dismiss search dropdown
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (searchContainerRef.current && !searchContainerRef.current.contains(event.target as Node)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Reset highlight index when query changes
  useEffect(() => {
    setHighlightedIndex(-1);
    if (searchQuery.trim().length > 0) {
      setDropdownOpen(true);
    }
  }, [searchQuery]);

  const handleLinkClick = (
    e: React.MouseEvent<HTMLAnchorElement>,
    callback: () => void
  ) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    callback();
  };

  const handleCategoryClick = (cat: string | null, sub?: string | null) => {
    onNavigateCategory(cat, sub ?? null);
    closeMobileMenu();
  };

  const handleSelectProduct = (product: Product) => {
    setDropdownOpen(false);
    searchInputRef.current?.blur();
    if (onSelectProduct) {
      onSelectProduct(product);
    }
  };

  const handleExecuteSearch = (query: string) => {
    setDropdownOpen(false);
    // Dismiss mobile on-screen keyboard so user clearly sees the filtered catalog
    searchInputRef.current?.blur();
    if (onSearchSubmit) {
      onSearchSubmit(query);
    } else {
      onSearchChange(query);
      const catalogEl = document.getElementById('catalogo') || document.getElementById('grid-productos');
      if (catalogEl) {
        const yOffset = -75;
        const y = catalogEl.getBoundingClientRect().top + window.pageYOffset + yOffset;
        window.scrollTo({ top: Math.max(0, y), behavior: 'smooth' });
      }
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (suggestions.length > 0) {
        setHighlightedIndex((prev) => (prev + 1) % suggestions.length);
        setDropdownOpen(true);
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (suggestions.length > 0) {
        setHighlightedIndex((prev) => (prev - 1 + suggestions.length) % suggestions.length);
        setDropdownOpen(true);
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (dropdownOpen && highlightedIndex >= 0 && suggestions[highlightedIndex]) {
        handleSelectProduct(suggestions[highlightedIndex]);
      } else {
        handleExecuteSearch(searchQuery);
      }
    } else if (e.key === 'Escape') {
      setDropdownOpen(false);
      searchInputRef.current?.blur();
    }
  };

  // Resilient text highlighter that works across accents, casing, and plurals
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
        <span className="text-[#B9788B] font-bold bg-[#F7E5E9]/90 rounded px-0.5">
          {match}
        </span>
        {after}
      </>
    );
  };

  // Dynamic categories + subcategories derived live from admin records and active catalog products
  const dynamicMobileCategories = useMemo(() => {
    const orderedNames =
      categories.length > 0 ? categories.map((c) => c.name) : [...OFFICIAL_CATEGORIES];
    const allNames = [...orderedNames];

    for (const p of products) {
      if (
        p.category &&
        isCatalogProductAvailable(p) &&
        !allNames.some((n) => n.trim().toLowerCase() === p.category.trim().toLowerCase())
      ) {
        allNames.push(p.category);
      }
    }

    return allNames
      .map((name) => {
        const catObj = categories.find(
          (c) => c.name.trim().toLowerCase() === name.trim().toLowerCase()
        );
        const catProducts = products.filter(
          (p) =>
            p.category.trim().toLowerCase() === name.trim().toLowerCase() &&
            isCatalogProductAvailable(p)
        );
        if (catProducts.length === 0) return null;

        const slug = getCategorySlug(name, categories);
        // Mobile menu automatically derives a representative thumbnail from an associated product photo
        const productThumbUrl =
          catProducts.find((p) => p.imageUrl?.trim())?.imageUrl?.trim() ||
          catObj?.imageUrl?.trim() ||
          '';

        const subList: Array<{ id: string; name: string; slug: string }> = [];
        const seenSubs = new Set<string>();

        for (const sub of catObj?.subcategories || []) {
          const hasSubProducts = catProducts.some(
            (p) => (p.subcategory || '').trim().toLowerCase() === sub.name.trim().toLowerCase()
          );
          if (hasSubProducts) {
            seenSubs.add(sub.name.trim().toLowerCase());
            subList.push({
              id: sub.id,
              name: sub.name,
              slug: getSubcategorySlug(sub.name, name, categories),
            });
          }
        }

        for (const p of catProducts) {
          const subName = (p.subcategory || '').trim();
          if (subName && !seenSubs.has(subName.toLowerCase())) {
            seenSubs.add(subName.toLowerCase());
            subList.push({
              id: `${slug}-${subName.toLowerCase()}`,
              name: subName,
              slug: getSubcategorySlug(subName, name, categories),
            });
          }
        }

        return {
          name,
          slug,
          imageUrl: productThumbUrl,
          subcategories: subList,
        };
      })
      .filter(Boolean) as Array<{
      name: string;
      slug: string;
      imageUrl: string;
      subcategories: Array<{ id: string; name: string; slug: string }>;
    }>;
  }, [categories, products]);


  const popularSearches = useMemo(() => {
    const candidates = ['Base', 'Corrector', 'Pestañina', 'Rubor', 'Polvo', 'Labial', 'Delineador', 'Gloss'];
    const matching = candidates.filter((term) =>
      products.some(
        (p) =>
          isCatalogProductAvailable(p) &&
          (matchesSearchQuery(p.name, term) ||
            matchesSearchQuery(p.category || '', term) ||
            matchesSearchQuery(p.subcategory || '', term) ||
            matchesSearchQuery(p.shortDescription || '', term) ||
            matchesSearchQuery(p.description || '', term))
      )
    );
    return matching.length > 0 ? matching.slice(0, 6) : ['Base', 'Corrector', 'Pestañina', 'Labial'];
  }, [products]);

  return (
    <header className="sticky top-0 z-40 bg-[#FFFDF9]/95 backdrop-blur-md border-b border-[#E8BFCB]/40 transition-colors w-full">
      {/* Main Top Bar */}
      <div className="w-full max-w-7xl mx-auto px-2 sm:px-6 md:px-4 lg:px-8 h-16 sm:h-18 md:h-18 lg:h-20 flex items-center justify-between gap-1 sm:gap-4 md:gap-2.5 lg:gap-6 xl:gap-8">
        
        {/* Zone 1: Brand Wordmark with Centered Imagotipo */}
        <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
          <a
            href="/"
            onClick={(e) =>
              handleLinkClick(e, () => {
                if (onNavigateHome) {
                  onNavigateHome();
                } else {
                  onNavigateCategory(null);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }
              })
            }
            className="text-left group cursor-pointer focus-visible:outline-none flex items-center gap-1.5 sm:gap-2.5 md:gap-2 lg:gap-3"
          >
            <div className="w-8 h-8 sm:w-10 sm:h-10 md:w-9.5 md:h-9.5 lg:w-11 lg:h-11 rounded-full flex items-center justify-center overflow-hidden shrink-0 relative">
              <img
                src="/assets/aistudio/dulzara_logo_transparent.webp"
                alt="Logo Dulzara"
                width={44}
                height={44}
                className="w-full h-full object-contain pointer-events-none mix-blend-multiply"
              />
            </div>
            <div className="flex flex-col">
              <div className="flex items-center gap-1 sm:gap-1.5">
                <span className="text-base sm:text-xl md:text-lg lg:text-2xl font-serif-brand font-semibold tracking-wider text-[#382A30] group-hover:text-[#B9788B] transition-colors whitespace-nowrap shrink-0">
                  DULZARA
                </span>
                <span className="text-[#B9788B] text-xs font-serif leading-none select-none" aria-hidden="true">✦</span>
              </div>
              <span className="text-[9px] md:text-[8.5px] lg:text-[10px] uppercase tracking-widest text-[#B9788B] font-sans -mt-0.5 hidden sm:block font-medium">
                Belleza & Cuidado
              </span>
            </div>
          </a>
        </div>

        {/* Zone 2: Desktop & Tablet Airy Editorial Navigation (Crawlable Links, Single-Line) */}
        <nav
          aria-label="Navegación principal"
          className={`hidden md:flex md:flex-1 items-center justify-center ${
            showSearchInput ? 'md:gap-3 lg:gap-5 xl:gap-7' : 'md:gap-4 lg:gap-6 xl:gap-8'
          } md:text-[13px] lg:text-[14px] xl:text-[14.5px] tracking-[0.01em] min-w-0 md:px-1.5 lg:px-3 overflow-x-auto no-scrollbar transition-all duration-200`}
        >
          <a
            href="/"
            onClick={(e) =>
              handleLinkClick(e, () => {
                if (onNavigateHome) {
                  onNavigateHome();
                } else {
                  handleCategoryClick(null);
                }
              })
            }
            className={`relative whitespace-nowrap shrink-0 py-1.5 transition-colors duration-200 cursor-pointer after:content-[''] after:absolute after:left-1/2 after:-translate-x-1/2 after:bottom-0 after:h-[2px] after:rounded-full after:bg-[#B9788B] after:transition-all after:duration-300 ${
              activeView === 'home' && activeCategory === null && !searchQuery
                ? 'text-[#382A30] font-semibold after:w-5 after:opacity-100'
                : 'text-[#382A30]/75 font-medium hover:text-[#B9788B] after:w-0 after:opacity-0 hover:after:w-3.5 hover:after:opacity-60'
            }`}
          >
            Inicio
          </a>
          <a
            href="/catalogo"
            onClick={(e) =>
              handleLinkClick(e, () => {
                if (onNavigateCatalog) {
                  onNavigateCatalog();
                } else {
                  handleCategoryClick(null);
                }
              })
            }
            className={`relative whitespace-nowrap shrink-0 py-1.5 transition-colors duration-200 cursor-pointer after:content-[''] after:absolute after:left-1/2 after:-translate-x-1/2 after:bottom-0 after:h-[2px] after:rounded-full after:bg-[#B9788B] after:transition-all after:duration-300 ${
              activeView === 'catalog'
                ? 'text-[#382A30] font-semibold after:w-5 after:opacity-100'
                : 'text-[#382A30]/75 font-medium hover:text-[#B9788B] after:w-0 after:opacity-0 hover:after:w-3.5 hover:after:opacity-60'
            }`}
          >
            Catálogo
          </a>
          <a
            href="/categorias"
            onClick={(e) =>
              handleLinkClick(e, () => {
                if (onNavigateCategories) {
                  onNavigateCategories();
                }
              })
            }
            className={`relative whitespace-nowrap shrink-0 py-1.5 transition-colors duration-200 cursor-pointer after:content-[''] after:absolute after:left-1/2 after:-translate-x-1/2 after:bottom-0 after:h-[2px] after:rounded-full after:bg-[#B9788B] after:transition-all after:duration-300 ${
              activeView === 'categories'
                ? 'text-[#382A30] font-semibold after:w-5 after:opacity-100'
                : 'text-[#382A30]/75 font-medium hover:text-[#B9788B] after:w-0 after:opacity-0 hover:after:w-3.5 hover:after:opacity-60'
            }`}
          >
            Categorías
          </a>

          <a
            href="/marcas"
            onClick={(e) =>
              handleLinkClick(e, () => {
                if (onNavigateBrands) {
                  onNavigateBrands();
                }
              })
            }
            className={`relative whitespace-nowrap shrink-0 py-1.5 transition-colors duration-200 cursor-pointer after:content-[''] after:absolute after:left-1/2 after:-translate-x-1/2 after:bottom-0 after:h-[2px] after:rounded-full after:bg-[#B9788B] after:transition-all after:duration-300 ${
              activeView === 'brands' || activeView === 'brand-detail'
                ? 'text-[#382A30] font-semibold after:w-5 after:opacity-100'
                : 'text-[#382A30]/75 font-medium hover:text-[#B9788B] after:w-0 after:opacity-0 hover:after:w-3.5 hover:after:opacity-60'
            }`}
          >
            Marcas
          </a>
        </nav>

        {/* Zone 3: Search, Admin Access, Shopping Bag, and Mobile Menu Pill */}
        <div className="flex items-center justify-end gap-1 sm:gap-3 md:gap-2 lg:gap-3 shrink-0">
          
          {/* Predictive Search Container with Autocomplete Dropdown */}
          <div className="static sm:relative flex items-center" ref={searchContainerRef}>
            {showSearchInput ? (
              <div className="flex items-center h-9 sm:h-9.5 md:h-9 lg:h-10 bg-[#FDF6F8] focus-within:bg-white border border-[#E8BFCB] focus-within:border-[#B9788B] focus-within:ring-2 focus-within:ring-[#F7E5E9] rounded-full pl-3 pr-1.5 sm:pl-3.5 sm:pr-2 md:pl-3 md:pr-1.5 lg:pl-4 lg:pr-2 w-38 min-[380px]:w-44 min-[420px]:w-52 sm:w-64 md:w-44 lg:w-64 xl:w-72 transition-all duration-200 shadow-[0_2px_10px_-2px_rgba(185,120,139,0.2)] animate-in fade-in zoom-in-95">
                <Search className="w-4 h-4 md:w-4 md:h-4 lg:w-[17px] lg:h-[17px] text-[#B9788B] mr-1.5 sm:mr-2 shrink-0" />
                <input
                  ref={searchInputRef}
                  type="text"
                  placeholder="Buscar..."
                  value={searchQuery}
                  onChange={(e) => onSearchChange(e.target.value)}
                  onFocus={() => setDropdownOpen(true)}
                  onKeyDown={handleKeyDown}
                  autoFocus
                  className="w-full h-full bg-transparent text-xs sm:text-[13px] md:text-[13px] lg:text-[14px] font-medium leading-none text-[#382A30] placeholder-[#382A30]/45 focus:outline-none min-w-0"
                />
                {searchQuery ? (
                  <button
                    onClick={() => {
                      onSearchChange('');
                      searchInputRef.current?.focus();
                    }}
                    aria-label="Borrar texto"
                    className="w-6 h-6 rounded-full flex items-center justify-center text-[#B9788B]/80 hover:text-[#382A30] hover:bg-[#F7E5E9] transition-colors shrink-0 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5 md:w-3.5 md:h-3.5 lg:w-4 lg:h-4" />
                  </button>
                ) : (
                  <button
                    onClick={() => {
                      setShowSearchInput(false);
                      setDropdownOpen(false);
                    }}
                    aria-label="Cerrar buscador"
                    className="w-6 h-6 rounded-full flex items-center justify-center text-[#B9788B]/80 hover:text-[#382A30] hover:bg-[#F7E5E9] transition-colors shrink-0 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5 md:w-3.5 md:h-3.5 lg:w-4 lg:h-4" />
                  </button>
                )}
              </div>
            ) : (
              <button
                onClick={() => {
                  setShowSearchInput(true);
                  setDropdownOpen(true);
                  setTimeout(() => searchInputRef.current?.focus(), 50);
                }}
                aria-label="Abrir buscador"
                className="group inline-flex items-center justify-center w-9 h-9 sm:w-9.5 sm:h-9.5 md:w-auto md:h-9 lg:h-10 md:pl-1.5 md:pr-3 lg:pl-1.5 lg:pr-4 rounded-full text-[#382A30]/85 hover:text-[#B9788B] hover:bg-[#F7E5E9]/65 transition-all duration-200 cursor-pointer md:gap-2 lg:gap-2.5 md:bg-[#FDF6F8] md:hover:bg-[#F7E5E9]/90 md:border md:border-[#E8BFCB] md:hover:border-[#B9788B]/80 md:text-[#382A30] md:shadow-2xs active:scale-95"
              >
                <Search
                  strokeWidth={2.25}
                  className="w-5 h-5 text-[#B9788B] md:w-6 md:h-6 md:p-1 lg:w-7 lg:h-7 lg:p-1.5 md:rounded-full md:bg-[#B9788B] md:text-white md:shadow-2xs shrink-0 transition-transform duration-200 group-hover:scale-105"
                />
                <span className="hidden md:inline-flex items-center justify-center flex-1 text-center md:text-[12.5px] lg:text-[13.5px] font-semibold leading-none tracking-[0.01em] text-[#382A30]/85 group-hover:text-[#382A30] -translate-y-[0.5px]">
                  Buscar
                </span>
              </button>
            )}

            {/* Google-Style Predictive Autocomplete Dropdown (Centered & unclipped on mobile, right-aligned on desktop) */}
            {dropdownOpen && showSearchInput && (
              <div className="absolute left-2.5 right-2.5 sm:left-auto sm:right-0 top-full mt-2 sm:w-96 max-w-none sm:max-w-md bg-white/98 backdrop-blur-md rounded-2xl shadow-2xl border border-[#E8BFCB] overflow-hidden z-50 animate-in fade-in slide-in-from-top-2 duration-150">
                
                {/* Matching Brand Quick Links */}
                {normalizedQuery.length > 0 && matchingBrands.length > 0 && (
                  <div className="border-b border-[#E8BFCB]/45 bg-[#FFFDF9]">
                    <div className="px-3.5 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#B9788B]">
                      Marcas
                    </div>
                    <div className="px-2.5 pb-2 flex flex-wrap gap-1.5">
                      {matchingBrands.map((brand) => (
                        <a
                          key={brand.id}
                          href={`/marcas/${getBrandSlug(brand)}`}
                          onClick={(e) => {
                            if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                            e.preventDefault();
                            setDropdownOpen(false);
                            searchInputRef.current?.blur();
                            if (onSelectBrand) {
                              onSelectBrand(brand);
                            }
                          }}
                          className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-xl bg-white hover:bg-[#F7E5E9]/70 border border-[#E8BFCB]/70 transition-colors"
                        >
                          <img
                            src={brand.logoUrl}
                            alt={brand.name}
                            loading="lazy"
                            decoding="async"
                            referrerPolicy="no-referrer"
                            className="w-5 h-5 object-contain shrink-0"
                          />
                          <span className="text-xs font-semibold text-[#382A30]">
                            {brand.name}
                          </span>
                          <ArrowRight className="w-3 h-3 text-[#B9788B]" />
                        </a>
                      ))}
                    </div>
                  </div>
                )}

                {/* Active search with suggestions */}
                {normalizedQuery.length > 0 && suggestions.length > 0 && (
                  <div>
                    <div className="px-3.5 py-2 bg-[#F7E5E9]/50 border-b border-[#E8BFCB]/40 flex items-center justify-between text-[11px] font-medium text-[#382A30]/70">
                      <span className="flex items-center gap-1.5">
                        <Sparkles className="w-3 h-3 text-[#B9788B]" />
                        Sugerencias ({totalMatches})
                      </span>
                      <span className="text-[10px] text-[#B9788B] hidden sm:inline flex items-center gap-1">
                        Presiona <CornerDownLeft className="w-2.5 h-2.5 inline" /> Enter para filtrar
                      </span>
                    </div>

                    <div className="divide-y divide-[#F7E5E9]/70 max-h-80 overflow-y-auto">
                      {suggestions.map((item, idx) => (
                        <button
                          key={item.id}
                          onClick={() => handleSelectProduct(item)}
                          onMouseEnter={() => setHighlightedIndex(idx)}
                          className={`w-full text-left p-2.5 sm:p-3 flex items-center gap-3 transition-colors cursor-pointer group ${
                            highlightedIndex === idx ? 'bg-[#F7E5E9]/80' : 'hover:bg-[#F7E5E9]/40'
                          }`}
                        >
                          {/* Product Thumbnail with Elegant Fallback */}
                          <div className="w-11 h-11 rounded-xl bg-[#F7E5E9] overflow-hidden shrink-0 border border-[#E8BFCB]/50 flex items-center justify-center relative">
                            {item.imageUrl ? (
                              <img
                                src={item.imageUrl}
                                alt={item.name}
                                loading="lazy"
                                decoding="async"
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                                onError={(e) => {
                                  (e.currentTarget as HTMLElement).style.display = 'none';
                                }}
                              />
                            ) : null}
                            <span className="text-xs text-[#B9788B] font-serif select-none">✦</span>
                          </div>

                          {/* Product Meta & Price */}
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="text-[9px] font-semibold uppercase tracking-wider text-[#B9788B] truncate">
                                {item.category}
                                {item.subcategory ? ` › ${item.subcategory}` : ''}
                              </span>
                              {item.catalogAvailability !== 'available' &&
                                item.stock <= 3 &&
                                item.stock > 0 && (
                                  <span className="text-[9px] bg-rose-100 text-rose-700 px-1 rounded-sm font-medium shrink-0">
                                    ¡Últimas unidades!
                                  </span>
                                )}
                            </div>
                            <h5 className="text-xs font-medium text-[#382A30] truncate group-hover:text-[#B9788B] transition-colors">
                              {renderHighlightedText(item.name, searchQuery)}
                            </h5>
                            <div className="flex items-center gap-2 mt-0.5">
                              <span className="text-xs font-bold text-[#382A30]">
                                {formatCOP(item.price)}
                              </span>
                              {item.originalPrice && item.originalPrice > item.price && (
                                <span className="text-[10px] text-[#382A30]/50 line-through">
                                  {formatCOP(item.originalPrice)}
                                </span>
                              )}
                            </div>
                          </div>

                          {/* Selection indicator icon */}
                          <div className="shrink-0 p-1 rounded-full text-[#B9788B]/60 group-hover:text-[#B9788B] group-hover:translate-x-0.5 transition-all">
                            <ArrowRight className="w-3.5 h-3.5" />
                          </div>
                        </button>
                      ))}
                    </div>

                    {/* View all matching results CTA */}
                    <button
                      onClick={() => handleExecuteSearch(searchQuery)}
                      className="w-full py-2.5 px-4 bg-[#F7E5E9]/60 hover:bg-[#F7E5E9] text-xs font-semibold text-[#B9788B] flex items-center justify-center gap-2 border-t border-[#E8BFCB]/50 transition-colors cursor-pointer"
                    >
                      <span>Ver los {totalMatches} productos para "{searchQuery}"</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {/* Active search with NO matches */}
                {normalizedQuery.length > 0 && suggestions.length === 0 && matchingBrands.length === 0 && (
                  <div className="p-5 text-center space-y-2">
                    <div className="w-10 h-10 rounded-full bg-[#F7E5E9] flex items-center justify-center mx-auto text-[#B9788B]">
                      <Search className="w-5 h-5" />
                    </div>
                    <p className="text-xs font-semibold text-[#382A30]">
                      No encontramos coincidencias para "{searchQuery}"
                    </p>
                    <p className="text-[11px] text-[#382A30]/60 max-w-xs mx-auto">
                      Intenta con palabras clave como labial, bruma, crema, o explora las categorías y marcas del menú.
                    </p>
                  </div>
                )}

                {/* Empty query state: Popular suggestions & quick picks */}
                {normalizedQuery.length === 0 && (
                  <div className="p-3.5 space-y-3">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-[#382A30]">
                      <TrendingUp className="w-3.5 h-3.5 text-[#B9788B]" />
                      <span>Búsquedas frecuentes</span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {popularSearches.map((term) => (
                        <button
                          key={term}
                          onClick={() => {
                            onSearchChange(term);
                            searchInputRef.current?.focus();
                          }}
                          className="px-2.5 py-1 rounded-full bg-[#F7E5E9] hover:bg-[#E8BFCB] text-[#382A30] text-[11px] font-medium transition-colors cursor-pointer flex items-center gap-1"
                        >
                          <Search className="w-2.5 h-2.5 text-[#B9788B]" />
                          <span>{term}</span>
                        </button>
                      ))}
                    </div>

                    <div className="pt-2 border-t border-[#E8BFCB]/30 flex items-center justify-between text-[11px] text-[#382A30]/70">
                      <span>Explora el catálogo completo</span>
                      <button
                        onClick={() => handleExecuteSearch('')}
                        className="text-[#B9788B] font-semibold hover:underline cursor-pointer flex items-center gap-1"
                      >
                        Ver todo <ArrowRight className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                )}

              </div>
            )}
          </div>

          {/* Discreet Admin Entry Icon Button (for store owners, subtle so it doesn't distract customers) */}
          <button
            onClick={onOpenAdmin}
            aria-label={isAdminLoggedIn ? 'Panel de Administración (Conectado)' : 'Acceso interno'}
            title={isAdminLoggedIn ? 'Panel de Administración (Conectado)' : 'Acceso interno'}
            className="hidden sm:flex items-center justify-center w-8 h-8 rounded-full text-[#382A30]/30 hover:text-[#B9788B] hover:bg-[#F7E5E9]/60 transition-colors cursor-pointer"
          >
            <ShieldCheck className={`w-4 h-4 ${isAdminLoggedIn ? 'text-emerald-600/80' : ''}`} />
          </button>

          {/* Shopping Bag CTA */}
          <button
            onClick={onOpenCart}
            aria-label="Abrir bolsa de compras"
            className="relative inline-flex items-center justify-center gap-1.5 sm:gap-2 px-2.5 sm:px-3.5 md:px-3.5 lg:px-5 py-1.5 sm:py-2 md:py-0 md:h-9 lg:h-10 rounded-full bg-[#B9788B] hover:bg-[#a6687a] text-white transition-all shadow-sm active:scale-95 shrink-0 cursor-pointer"
          >
            <div className="relative flex items-center justify-center">
              <ShoppingBag className="w-4 h-4 md:w-4 md:h-4 lg:w-[17px] lg:h-[17px]" />
              {cartCount > 0 && (
                <span className="absolute -top-2 -right-2 bg-[#382A30] text-white text-[10px] font-bold w-4 h-4 rounded-full flex items-center justify-center tabular-nums">
                  {cartCount}
                </span>
              )}
            </div>
            <span className="text-xs md:text-[12.5px] lg:text-[14px] font-medium leading-none hidden sm:inline-flex items-center whitespace-nowrap">
              {cartCount > 0 ? formatCOP(cartSubtotal) : 'Bolsa'}
            </span>
          </button>

          {/* Mobile Menu Pill Button */}
          {!showSearchInput && (
            <button
              onClick={() => {
                if (mobileMenuOpen) {
                  closeMobileMenu();
                } else {
                  setMobileMenuLevel('root');
                  setMobileMenuOpen(true);
                }
              }}
              aria-label="Menú móvil"
              aria-expanded={mobileMenuOpen}
              className={`md:hidden relative overflow-hidden bg-[#F7E5E9] text-[#382A30] border border-[#E8BFCB] rounded-full px-2.5 sm:px-3 py-1.5 flex items-center gap-1.5 text-xs font-semibold hover:bg-[#ebd3d9] hover:border-[#B9788B]/70 transition-all shrink-0 active:scale-95 cursor-pointer ${
                mobileMenuOpen ? 'shadow-xs' : 'animate-dulzara-menu-halo'
              }`}
            >
              {!mobileMenuOpen && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-0 left-0 w-1/2 bg-gradient-to-r from-transparent via-white/75 to-transparent animate-dulzara-menu-sheen"
                />
              )}
              {mobileMenuOpen ? (
                <X className="relative w-3.5 h-3.5 text-[#B9788B]" />
              ) : (
                <span
                  aria-hidden="true"
                  className="relative w-3.5 h-3 flex flex-col justify-between py-[1px] shrink-0"
                >
                  <span className="block w-3.5 h-[1.75px] rounded-full bg-[#B9788B] animate-dulzara-menu-bar-1" />
                  <span className="block w-2.5 h-[1.75px] rounded-full bg-[#A95F74] animate-dulzara-menu-bar-2" />
                  <span className="block w-3 h-[1.75px] rounded-full bg-[#B9788B] animate-dulzara-menu-bar-3" />
                </span>
              )}
              <span className="relative">Menú</span>
            </button>
          )}
        </div>
      </div>

      {/* Redesigned 2-Level Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="md:hidden border-t border-[#E8BFCB]/60 bg-gradient-to-b from-[#FFFDF9] via-[#FFF9FB] to-[#FDF3F6] px-3.5 sm:px-6 pt-3.5 pb-3 shadow-[0_16px_32px_-12px_rgba(56,42,48,0.16)] animate-in fade-in slide-in-from-top-1 duration-200">
          {mobileMenuLevel === 'root' && (
            <div className="space-y-3">
              {/* Level 1: Strictly 3 Boutique Cards — Full-width primary + 2 equal secondary */}
              <div className="grid grid-cols-2 gap-2.5">
                {/* Card 1: Todos los productos (Full Width, Primary Emphasis) */}
                <a
                  href="/catalogo"
                  onClick={(e) =>
                    handleLinkClick(e, () => {
                      closeMobileMenu();
                      if (onNavigateCatalog) {
                        onNavigateCatalog();
                      } else {
                        handleCategoryClick(null);
                      }
                    })
                  }
                  className={`col-span-2 group relative rounded-2xl border px-4 py-3.5 transition-all duration-200 active:scale-[0.99] flex items-center justify-between gap-3 ${
                    activeView === 'catalog' && !activeCategory && !searchQuery
                      ? 'bg-gradient-to-r from-[#F9E8EE] via-[#FDF4F6] to-white border-[#B9788B] shadow-[0_6px_18px_-8px_rgba(185,120,139,0.38)]'
                      : 'bg-gradient-to-r from-[#FDF2F5] via-[#FFF9FB] to-white border-[#E8BFCB] hover:border-[#B9788B] shadow-[0_4px_14px_-8px_rgba(56,42,48,0.12)]'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-11 h-11 rounded-xl bg-[#B9788B] text-white flex items-center justify-center shrink-0 shadow-[0_4px_12px_-4px_rgba(185,120,139,0.55)]">
                      <ShoppingBag className="w-5 h-5" strokeWidth={1.9} />
                    </span>
                    <div className="min-w-0">
                      <span className="block text-[15px] font-serif-brand font-semibold text-[#382A30] leading-tight">
                        Todos los productos
                      </span>
                      <span className="block text-[11.5px] text-[#382A30]/65 mt-0.5 leading-snug">
                        Explora el catálogo completo
                      </span>
                    </div>
                  </div>
                  <span className="w-8 h-8 rounded-full bg-white/90 border border-[#E8BFCB]/80 flex items-center justify-center text-[#B9788B] group-hover:translate-x-0.5 transition-transform shrink-0">
                    <ArrowRight className="w-4 h-4" />
                  </span>
                </a>

                {/* Card 2: Categorías (Half Width, Opens Level 2 Categories) */}
                <button
                  type="button"
                  onClick={() => setMobileMenuLevel('categories')}
                  className={`col-span-1 group text-left rounded-2xl border p-3.5 transition-all duration-200 active:scale-[0.98] cursor-pointer flex flex-col justify-between gap-3 ${
                    activeView === 'categories' || activeView === 'category-detail'
                      ? 'bg-[#F9EAEF] border-[#B9788B] shadow-[0_4px_14px_-8px_rgba(185,120,139,0.32)]'
                      : 'bg-white/95 hover:bg-white border-[#E8BFCB]/80 hover:border-[#B9788B]/80 shadow-[0_2px_10px_-6px_rgba(56,42,48,0.08)]'
                  }`}
                >
                  <div className="flex items-center justify-between w-full">
                    <span className="w-10 h-10 rounded-xl bg-[#FDF2F5] border border-[#E8BFCB]/70 text-[#B9788B] flex items-center justify-center shrink-0">
                      <LayoutGrid className="w-4.5 h-4.5" strokeWidth={1.9} />
                    </span>
                    <ChevronRight className="w-4 h-4 text-[#B9788B]/80 group-hover:translate-x-0.5 transition-transform" />
                  </div>
                  <div className="min-w-0">
                    <span className="block text-[14px] font-serif-brand font-semibold text-[#382A30] leading-tight">
                      Categorías
                    </span>
                    <span className="block text-[11px] text-[#382A30]/60 mt-0.5 leading-snug">
                      Explorar secciones
                    </span>
                  </div>
                </button>

                {/* Card 3: Marcas (Half Width, Opens Level 2 Brands) */}
                <button
                  type="button"
                  onClick={() => setMobileMenuLevel('brands')}
                  className={`col-span-1 group text-left rounded-2xl border p-3.5 transition-all duration-200 active:scale-[0.98] cursor-pointer flex flex-col justify-between gap-3 ${
                    activeView === 'brands' || activeView === 'brand-detail'
                      ? 'bg-[#F9EAEF] border-[#B9788B] shadow-[0_4px_14px_-8px_rgba(185,120,139,0.32)]'
                      : 'bg-white/95 hover:bg-white border-[#E8BFCB]/80 hover:border-[#B9788B]/80 shadow-[0_2px_10px_-6px_rgba(56,42,48,0.08)]'
                  }`}
                >
                  <div className="flex items-center justify-between w-full">
                    <span className="w-10 h-10 rounded-xl bg-[#FDF2F5] border border-[#E8BFCB]/70 text-[#B9788B] flex items-center justify-center shrink-0">
                      <Tag className="w-4.5 h-4.5" strokeWidth={1.9} />
                    </span>
                    <ChevronRight className="w-4 h-4 text-[#B9788B]/80 group-hover:translate-x-0.5 transition-transform" />
                  </div>
                  <div className="min-w-0">
                    <span className="block text-[14px] font-serif-brand font-semibold text-[#382A30] leading-tight">
                      Marcas
                    </span>
                    <span className="block text-[11px] text-[#382A30]/60 mt-0.5 leading-snug">
                      Tus favoritas
                    </span>
                  </div>
                </button>
              </div>

              {/* Subtle Boutique Delivery Footer + Discreet Admin Access */}
              <div className="relative pt-2.5 border-t border-[#E8BFCB]/40 flex items-center justify-center">
                <span className="text-[11px] text-[#382A30]/75 text-center">
                  Domicilios en{' '}
                  <strong className="font-serif-brand italic font-semibold text-[#B9788B] text-[12px]">
                    Barranquilla y Soledad
                  </strong>
                </span>
                <button
                  onClick={() => {
                    onOpenAdmin();
                    closeMobileMenu();
                  }}
                  aria-label="Acceso interno"
                  title="Acceso interno"
                  className="absolute right-0 top-1/2 -translate-y-1/2 mt-1 w-7 h-7 rounded-full flex items-center justify-center text-[#382A30]/25 hover:text-[#B9788B] hover:bg-[#F7E5E9]/60 transition-colors cursor-pointer"
                >
                  <ShieldCheck className={`w-3.5 h-3.5 ${isAdminLoggedIn ? 'text-emerald-600/75' : ''}`} />
                </button>
              </div>
            </div>
          )}

          {/* Level 2: Dynamic Categories & Subcategories */}
          {mobileMenuLevel === 'categories' && (
            <div className="space-y-3 animate-in fade-in slide-in-from-right-2 duration-200">
              {/* Submenu Header */}
              <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[#E8BFCB]/45">
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuLevel('root');
                    setExpandedMobileCat(null);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 -ml-1 rounded-full text-xs font-semibold text-[#9A5A6D] hover:text-[#382A30] hover:bg-[#F7E5E9]/60 transition-colors cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                  <span>Volver</span>
                </button>
                <span className="text-sm font-serif-brand font-semibold text-[#382A30]">
                  Categorías
                </span>
                <span className="w-14" aria-hidden="true" />
              </div>

              {/* Direct access to full Categories page */}
              <a
                href="/categorias"
                onClick={(e) =>
                  handleLinkClick(e, () => {
                    closeMobileMenu();
                    if (onNavigateCategories) {
                      onNavigateCategories();
                    }
                  })
                }
                className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-[#FDF2F5] hover:bg-[#F8E4EB] text-xs font-semibold text-[#382A30] transition-colors"
              >
                <span className="flex items-center gap-2">
                  <LayoutGrid className="w-3.5 h-3.5 text-[#B9788B]" />
                  <span>Ver todas las categorías</span>
                </span>
                <ArrowRight className="w-3.5 h-3.5 text-[#B9788B]" />
              </a>

              {/* Dynamic Category List: Clean unified surface with hairline dividers (zero excessive boxes, zero counters) */}
              <div className="max-h-[56vh] overflow-y-auto pr-0.5">
                {dynamicMobileCategories.length === 0 ? (
                  <p className="text-xs text-[#382A30]/60 text-center py-5">
                    No hay categorías activas en este momento.
                  </p>
                ) : (
                  <div className="rounded-2xl bg-white/95 border border-[#E8BFCB]/55 divide-y divide-[#F4E4E9] overflow-hidden shadow-[0_2px_12px_-8px_rgba(56,42,48,0.08)]">
                    {dynamicMobileCategories.map((cat) => {
                      const hasSubs = cat.subcategories.length > 0;
                      const isExpanded = expandedMobileCat === cat.slug;
                      const isSelected =
                        activeView === 'category-detail' &&
                        activeCategory?.trim().toLowerCase() === cat.name.trim().toLowerCase();

                      return (
                        <div
                          key={cat.slug}
                          className={`transition-colors ${
                            isSelected ? 'bg-[#FDF5F7]/80' : 'bg-transparent'
                          }`}
                        >
                          <div className="flex items-center min-h-[52px]">
                            <a
                              href={`/categorias/${cat.slug}`}
                              onClick={(e) =>
                                handleLinkClick(e, () => handleCategoryClick(cat.name, null))
                              }
                              className="flex-1 min-w-0 flex items-center gap-3 px-3 py-2.5 text-left"
                            >
                              <span className="w-9 h-9 rounded-xl bg-[#FAF2F4] border border-[#F0DCE3]/80 flex items-center justify-center shrink-0 overflow-hidden">
                                {cat.imageUrl ? (
                                  <img
                                    src={cat.imageUrl}
                                    alt=""
                                    aria-hidden="true"
                                    loading="lazy"
                                    referrerPolicy="no-referrer"
                                    className="w-full h-full object-cover object-center"
                                  />
                                ) : (
                                  <Layers className="w-4 h-4 text-[#B9788B]/80" />
                                )}
                              </span>
                              <span
                                className={`text-[13.5px] leading-snug truncate ${
                                  isSelected
                                    ? 'font-semibold text-[#B9788B]'
                                    : 'font-medium text-[#382A30]'
                                }`}
                              >
                                {cat.name}
                              </span>
                            </a>

                            {hasSubs ? (
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedMobileCat((prev) =>
                                    prev === cat.slug ? null : cat.slug
                                  )
                                }
                                aria-expanded={isExpanded}
                                aria-label={`Ver subcategorías de ${cat.name}`}
                                className="w-11 h-11 mr-1 rounded-xl text-[#9A5A6D] hover:bg-[#FDF4F6] transition-colors cursor-pointer shrink-0 flex items-center justify-center"
                              >
                                <ChevronDown
                                  className={`w-4 h-4 transition-transform duration-200 ${
                                    isExpanded ? 'rotate-180 text-[#382A30]' : ''
                                  }`}
                                />
                              </button>
                            ) : (
                              <span className="pr-3.5 text-[#B9788B]/65 pointer-events-none shrink-0">
                                <ChevronRight className="w-4 h-4" />
                              </span>
                            )}
                          </div>

                          {/* Indented Subcategories Panel (distinct hierarchy, clean links, zero counters) */}
                          {hasSubs && isExpanded && (
                            <div className="bg-[#FDF7F9]/90 border-t border-[#F4E4E9] pl-14 pr-3.5 py-2 space-y-0.5 animate-in fade-in duration-150">
                              <a
                                href={`/categorias/${cat.slug}`}
                                onClick={(e) =>
                                  handleLinkClick(e, () => handleCategoryClick(cat.name, null))
                                }
                                className="flex items-center justify-between py-2 text-[12px] font-semibold text-[#B9788B] hover:text-[#382A30] transition-colors"
                              >
                                <span>Ver todo en {cat.name}</span>
                                <ArrowRight className="w-3.5 h-3.5 opacity-75" />
                              </a>
                              {cat.subcategories.map((sub) => (
                                <a
                                  key={sub.id}
                                  href={`/categorias/${cat.slug}/${sub.slug}`}
                                  onClick={(e) =>
                                    handleLinkClick(e, () =>
                                      handleCategoryClick(cat.name, sub.name)
                                    )
                                  }
                                  className="flex items-center justify-between py-2 text-[12.5px] font-normal text-[#4A3840] hover:text-[#B9788B] border-t border-[#F4E4E9]/75 transition-colors"
                                >
                                  <span className="truncate">{sub.name}</span>
                                  <ChevronRight className="w-3.5 h-3.5 text-[#C79AA8] shrink-0" />
                                </a>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Level 2: Dynamic Brands Showcase Grid */}
          {mobileMenuLevel === 'brands' && (
            <div className="space-y-3 animate-in fade-in slide-in-from-right-2 duration-200">
              {/* Submenu Header */}
              <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[#E8BFCB]/45">
                <button
                  type="button"
                  onClick={() => setMobileMenuLevel('root')}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 -ml-1 rounded-full text-xs font-semibold text-[#9A5A6D] hover:text-[#382A30] hover:bg-[#F7E5E9]/60 transition-colors cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                  <span>Volver</span>
                </button>
                <span className="text-sm font-serif-brand font-semibold text-[#382A30]">
                  Marcas
                </span>
                <span className="w-14" aria-hidden="true" />
              </div>

              {brands.length === 0 ? (
                <p className="text-xs text-[#382A30]/60 text-center py-5">
                  Pronto descubrirás nuestras marcas registradas aquí.
                </p>
              ) : (
                <div className="max-h-[50vh] overflow-y-auto grid grid-cols-2 gap-2.5 pr-0.5">
                  {brands.map((brand) => (
                    <BrandLogoCard
                      key={brand.id}
                      brand={brand}
                      variant="compact"
                      onSelect={(selected) => {
                        closeMobileMenu();
                        if (onSelectBrand) {
                          onSelectBrand(selected);
                        }
                      }}
                    />
                  ))}
                </div>
              )}

              {/* Footer CTA: Explorar todas las marcas */}
              <a
                href="/marcas"
                onClick={(e) =>
                  handleLinkClick(e, () => {
                    closeMobileMenu();
                    if (onNavigateBrands) {
                      onNavigateBrands();
                    }
                  })
                }
                className="flex items-center justify-center gap-2 w-full px-4 py-2.5 rounded-full bg-[#382A30] hover:bg-[#B9788B] text-white text-xs font-semibold transition-colors"
              >
                <span>Explorar todas las marcas</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </a>
            </div>
          )}
        </div>
      )}
    </header>
  );
};
