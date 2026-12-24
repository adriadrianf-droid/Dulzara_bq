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
import { BrandLogoCard, BrandLogoStage } from './BrandLogoCard';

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
  const [failedCategoryImages, setFailedCategoryImages] = useState<Record<string, boolean>>({});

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
        <span className="text-[#A84B68] font-bold bg-[#F7ECEF] rounded px-0.5">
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
        // Strictly use the real admin-configured category image (never substitute random product photos)
        const categoryImageUrl = catObj?.imageUrl?.trim() || '';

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
          imageUrl: categoryImageUrl,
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
    <header className="sticky top-0 z-40 bg-[#FFFDFB]/95 backdrop-blur-md border-b border-[#DEC0CA]/45 transition-colors w-full">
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
                <span className="text-base sm:text-xl md:text-lg lg:text-2xl font-serif-brand font-semibold tracking-wider text-[#592B40] group-hover:text-[#A84B68] transition-colors whitespace-nowrap shrink-0">
                  DULZARA
                </span>
                <span className="text-[#A84B68] text-xs font-serif leading-none select-none" aria-hidden="true">✦</span>
              </div>
              <span className="text-[9px] md:text-[8.5px] lg:text-[10px] uppercase tracking-widest text-[#7A4E63] font-sans -mt-0.5 hidden sm:block font-medium">
                Belleza & Cuidado
              </span>
            </div>
          </a>
        </div>

        {/* Zone 2: Desktop & Tablet Airy Editorial Navigation */}
        <nav
          aria-label="Navegación principal"
          className={`hidden md:flex md:flex-1 items-center justify-center ${
            showSearchInput ? 'md:gap-3 lg:gap-5 xl:gap-7' : 'md:gap-4 lg:gap-6 xl:gap-8'
          } md:text-[13px] lg:text-[14px] xl:text-[14.5px] tracking-[0.01em] min-w-0 md:px-1.5 lg:px-3 py-1 -my-1 overflow-x-auto no-scrollbar transition-all duration-200`}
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
            className={`relative whitespace-nowrap shrink-0 py-1.5 transition-colors duration-200 cursor-pointer after:content-[''] after:absolute after:left-1/2 after:-translate-x-1/2 after:bottom-0 after:h-[2px] after:rounded-full after:bg-[#A84B68] after:transition-all after:duration-300 ${
              activeView === 'home' && activeCategory === null && !searchQuery
                ? 'text-[#592B40] font-semibold after:w-5 after:opacity-100'
                : 'text-[#7A4E63] font-medium hover:text-[#A84B68] after:w-0 after:opacity-0 hover:after:w-3.5 hover:after:opacity-70'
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
            className={`relative whitespace-nowrap shrink-0 py-1.5 transition-colors duration-200 cursor-pointer after:content-[''] after:absolute after:left-1/2 after:-translate-x-1/2 after:bottom-0 after:h-[2px] after:rounded-full after:bg-[#A84B68] after:transition-all after:duration-300 ${
              activeView === 'catalog'
                ? 'text-[#592B40] font-semibold after:w-5 after:opacity-100'
                : 'text-[#7A4E63] font-medium hover:text-[#A84B68] after:w-0 after:opacity-0 hover:after:w-3.5 hover:after:opacity-70'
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
            className={`relative whitespace-nowrap shrink-0 py-1.5 transition-colors duration-200 cursor-pointer after:content-[''] after:absolute after:left-1/2 after:-translate-x-1/2 after:bottom-0 after:h-[2px] after:rounded-full after:bg-[#A84B68] after:transition-all after:duration-300 ${
              activeView === 'categories' || activeView === 'category-detail'
                ? 'text-[#592B40] font-semibold after:w-5 after:opacity-100'
                : 'text-[#7A4E63] font-medium hover:text-[#A84B68] after:w-0 after:opacity-0 hover:after:w-3.5 hover:after:opacity-70'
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
            className={`relative whitespace-nowrap shrink-0 py-1.5 transition-colors duration-200 cursor-pointer after:content-[''] after:absolute after:left-1/2 after:-translate-x-1/2 after:bottom-0 after:h-[2px] after:rounded-full after:bg-[#A84B68] after:transition-all after:duration-300 ${
              activeView === 'brands' || activeView === 'brand-detail'
                ? 'text-[#592B40] font-semibold after:w-5 after:opacity-100'
                : 'text-[#7A4E63] font-medium hover:text-[#A84B68] after:w-0 after:opacity-0 hover:after:w-3.5 hover:after:opacity-70'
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
              <div className="flex items-center h-9 sm:h-9.5 md:h-9 lg:h-10 bg-[#FBF5F7] focus-within:bg-[#FFFDFB] border border-[#DEC0CA]/60 focus-within:border-[#A84B68] focus-within:shadow-[0_0_0_3.5px_rgba(230,193,204,0.42)] rounded-full pl-3 pr-1.5 sm:pl-3.5 sm:pr-2 md:pl-3 md:pr-1.5 lg:pl-4 lg:pr-2 w-38 min-[380px]:w-44 min-[420px]:w-52 sm:w-64 md:w-44 lg:w-64 xl:w-72 transition-all duration-200 shadow-xs animate-in fade-in zoom-in-95">
                <Search className="w-4 h-4 md:w-4 md:h-4 lg:w-[17px] lg:h-[17px] text-[#A84B68] mr-1.5 sm:mr-2 shrink-0" />
                <input
                  ref={searchInputRef}
                  type="text"
                  placeholder="Buscar..."
                  value={searchQuery}
                  onChange={(e) => onSearchChange(e.target.value)}
                  onFocus={() => setDropdownOpen(true)}
                  onKeyDown={handleKeyDown}
                  autoFocus
                  className="w-full h-full bg-transparent text-xs sm:text-[13px] md:text-[13px] lg:text-[14px] font-medium leading-none text-[#592B40] placeholder-[#7A4E63]/70 focus:outline-none focus:shadow-none! min-w-0"
                />
                {searchQuery ? (
                  <button
                    type="button"
                    onClick={() => {
                      onSearchChange('');
                      searchInputRef.current?.focus();
                    }}
                    aria-label="Borrar texto"
                    className="w-6 h-6 rounded-full flex items-center justify-center text-[#7A4E63] hover:text-[#592B40] hover:bg-[#F7ECEF] transition-colors shrink-0 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5 md:w-3.5 md:h-3.5 lg:w-4 lg:h-4" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setShowSearchInput(false);
                      setDropdownOpen(false);
                    }}
                    aria-label="Cerrar buscador"
                    className="w-6 h-6 rounded-full flex items-center justify-center text-[#7A4E63] hover:text-[#592B40] hover:bg-[#F7ECEF] transition-colors shrink-0 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5 md:w-3.5 md:h-3.5 lg:w-4 lg:h-4" />
                  </button>
                )}
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setShowSearchInput(true);
                  setDropdownOpen(true);
                  setTimeout(() => searchInputRef.current?.focus(), 50);
                }}
                aria-label="Abrir buscador"
                className="group inline-flex items-center justify-center w-9 h-9 sm:w-9.5 sm:h-9.5 md:w-auto md:h-9 lg:h-10 md:pl-1.5 md:pr-3 lg:pl-1.5 lg:pr-4 rounded-full text-[#592B40] hover:text-[#A84B68] hover:bg-[#F7ECEF] transition-all duration-200 cursor-pointer md:gap-2 lg:gap-2.5 md:bg-[#FBF5F7] md:hover:bg-[#F7ECEF] md:border md:border-[#DEC0CA]/60 md:hover:border-[#A84B68] md:text-[#592B40] md:shadow-2xs active:scale-95"
              >
                <Search
                  strokeWidth={2.25}
                  className="w-5 h-5 text-[#A84B68] md:w-6 md:h-6 md:p-1 lg:w-7 lg:h-7 lg:p-1.5 md:rounded-full md:bg-[#A84B68] md:text-white md:shadow-2xs shrink-0 transition-transform duration-200 group-hover:scale-105"
                />
                <span className="hidden md:inline-flex items-center justify-center text-center md:text-[12.5px] lg:text-[13.5px] font-semibold leading-none tracking-[0.01em] text-[#592B40]">
                  Buscar
                </span>
              </button>
            )}

            {/* Google-Style Predictive Autocomplete Dropdown */}
            {dropdownOpen && showSearchInput && (
              <div className="absolute left-2.5 right-2.5 sm:left-auto sm:right-0 top-full mt-2 sm:w-96 max-w-none sm:max-w-md bg-[#FFFDFB]/98 backdrop-blur-md rounded-2xl shadow-2xl border border-[#DEC0CA]/60 overflow-hidden z-50 animate-in fade-in slide-in-from-top-2 duration-150">
                
                {/* Matching Brand Quick Links */}
                {normalizedQuery.length > 0 && matchingBrands.length > 0 && (
                  <div className="border-b border-[#DEC0CA]/40 bg-[#FBF5F7]">
                    <div className="px-3.5 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#A84B68]">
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
                          className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-xl bg-[#FFFDFB] hover:bg-[#F7ECEF] border border-[#DEC0CA]/55 hover:border-[#A84B68] transition-colors"
                        >
                          <BrandLogoStage
                            logoUrl={brand.logoUrl}
                            brandName={brand.name}
                            className="w-6 h-6 rounded-lg border border-[#DEC0CA]/45 p-0.5 shrink-0"
                          />
                          <span className="text-xs font-semibold text-[#592B40] leading-none">
                            {brand.name}
                          </span>
                          <ArrowRight className="w-3 h-3 text-[#A84B68] shrink-0" />
                        </a>
                      ))}
                    </div>
                  </div>
                )}

                {/* Active search with suggestions */}
                {normalizedQuery.length > 0 && suggestions.length > 0 && (
                  <div>
                    <div className="px-3.5 py-2 bg-[#FBF5F7] border-b border-[#DEC0CA]/40 flex items-center justify-between text-[11px] font-medium text-[#7A4E63]">
                      <span className="flex items-center gap-1.5">
                        <Sparkles className="w-3 h-3 text-[#A84B68]" />
                        Sugerencias ({totalMatches})
                      </span>
                      <span className="text-[10px] text-[#A84B68] hidden sm:inline-flex items-center gap-1">
                        Presiona <CornerDownLeft className="w-2.5 h-2.5 inline" /> Enter para filtrar
                      </span>
                    </div>

                    <div className="divide-y divide-[#DEC0CA]/25 max-h-80 overflow-y-auto">
                      {suggestions.map((item, idx) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => handleSelectProduct(item)}
                          onMouseEnter={() => setHighlightedIndex(idx)}
                          className={`w-full text-left p-2.5 sm:p-3 flex items-center gap-3 transition-colors cursor-pointer group ${
                            highlightedIndex === idx ? 'bg-[#F7ECEF]' : 'hover:bg-[#FBF5F7]'
                          }`}
                        >
                          {/* Product Thumbnail */}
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
                                  <span className="text-[9px] bg-[#FDF0F3] text-[#A6203F] px-1 rounded-sm font-medium shrink-0">
                                    ¡Últimas unidades!
                                  </span>
                                )}
                            </div>
                            <h5 className="text-xs font-medium text-[#592B40] truncate group-hover:text-[#A84B68] transition-colors">
                              {renderHighlightedText(item.name, searchQuery)}
                            </h5>
                            <div className="flex items-center gap-2 mt-0.5">
                              <span
                                className={`text-xs font-bold ${
                                  item.originalPrice && item.originalPrice > item.price
                                    ? 'text-[#A84B68]'
                                    : 'text-[#592B40]'
                                }`}
                              >
                                {formatCOP(item.price)}
                              </span>
                              {item.originalPrice && item.originalPrice > item.price && (
                                <span className="text-[10px] text-[#7A4E63]/80 line-through">
                                  {formatCOP(item.originalPrice)}
                                </span>
                              )}
                            </div>
                          </div>

                          {/* Selection indicator icon */}
                          <div className="shrink-0 p-1 rounded-full text-[#7A4E63] group-hover:text-[#A84B68] group-hover:translate-x-0.5 transition-all">
                            <ArrowRight className="w-3.5 h-3.5" />
                          </div>
                        </button>
                      ))}
                    </div>

                    {/* View all matching results CTA */}
                    <button
                      type="button"
                      onClick={() => handleExecuteSearch(searchQuery)}
                      className="w-full py-2.5 px-4 bg-[#FBF5F7] hover:bg-[#F7ECEF] text-xs font-semibold text-[#A84B68] flex items-center justify-center gap-2 border-t border-[#DEC0CA]/45 transition-colors cursor-pointer"
                    >
                      <span className="leading-none">Ver los {totalMatches} productos para "{searchQuery}"</span>
                      <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                    </button>
                  </div>
                )}

                {/* Active search with NO matches */}
                {normalizedQuery.length > 0 && suggestions.length === 0 && matchingBrands.length === 0 && (
                  <div className="p-5 text-center space-y-2">
                    <div className="w-10 h-10 rounded-full bg-[#F7ECEF] flex items-center justify-center mx-auto text-[#A84B68]">
                      <Search className="w-5 h-5" />
                    </div>
                    <p className="text-xs font-semibold text-[#592B40]">
                      No encontramos coincidencias para "{searchQuery}"
                    </p>
                    <p className="text-[11px] text-[#7A4E63] max-w-xs mx-auto">
                      Intenta con palabras clave como labial, bruma, crema, o explora las categorías y marcas del menú.
                    </p>
                  </div>
                )}

                {/* Empty query state: Popular suggestions & quick picks */}
                {normalizedQuery.length === 0 && (
                  <div className="p-3.5 space-y-3">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-[#592B40]">
                      <TrendingUp className="w-3.5 h-3.5 text-[#A84B68]" />
                      <span>Búsquedas frecuentes</span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {popularSearches.map((term) => (
                        <button
                          key={term}
                          type="button"
                          onClick={() => {
                            onSearchChange(term);
                            searchInputRef.current?.focus();
                          }}
                          className="px-2.5 py-1 rounded-full bg-[#F7ECEF] hover:bg-[#E6C1CC]/45 text-[#592B40] text-[11px] font-medium transition-colors cursor-pointer inline-flex items-center justify-center gap-1"
                        >
                          <Search className="w-2.5 h-2.5 text-[#A84B68] shrink-0" />
                          <span className="leading-none">{term}</span>
                        </button>
                      ))}
                    </div>

                    <div className="pt-2 border-t border-[#DEC0CA]/35 flex items-center justify-between text-[11px] text-[#7A4E63]">
                      <span>Explora el catálogo completo</span>
                      <button
                        type="button"
                        onClick={() => handleExecuteSearch('')}
                        className="text-[#A84B68] hover:text-[#8F3B56] font-semibold hover:underline cursor-pointer inline-flex items-center gap-1"
                      >
                        <span className="leading-none">Ver todo</span>
                        <ArrowRight className="w-3 h-3 shrink-0" />
                      </button>
                    </div>
                  </div>
                )}

              </div>
            )}
          </div>

          {/* Discreet Admin Entry Icon Button */}
          <button
            type="button"
            onClick={onOpenAdmin}
            aria-label={isAdminLoggedIn ? 'Panel de Administración (Conectado)' : 'Acceso interno'}
            title={isAdminLoggedIn ? 'Panel de Administración (Conectado)' : 'Acceso interno'}
            className="hidden sm:flex items-center justify-center w-8 h-8 rounded-full text-[#7A4E63]/55 hover:text-[#A84B68] hover:bg-[#F7ECEF] transition-colors cursor-pointer"
          >
            <ShieldCheck className={`w-4 h-4 ${isAdminLoggedIn ? 'text-[#215B44]' : ''}`} />
          </button>

          {/* Shopping Bag CTA */}
          <button
            type="button"
            onClick={onOpenCart}
            aria-label="Abrir bolsa de compras"
            className="btn-dulzara-primary relative inline-flex items-center justify-center gap-1.5 sm:gap-2 px-2.5 sm:px-3.5 md:px-3.5 lg:px-5 py-1.5 sm:py-2 md:py-0 md:h-9 lg:h-10 rounded-full active:scale-95 shrink-0 cursor-pointer"
          >
            <div className="relative flex items-center justify-center">
              <ShoppingBag className="w-4 h-4 md:w-4 md:h-4 lg:w-[17px] lg:h-[17px]" />
              {cartCount > 0 && (
                <span className="absolute -top-2 -right-2 bg-[#4A2334] text-white text-[10px] font-bold w-4 h-4 rounded-full flex items-center justify-center leading-none tabular-nums">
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
              type="button"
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
              className={`md:hidden relative overflow-hidden bg-[#F7ECEF] text-[#592B40] border border-[#DEC0CA]/65 rounded-full px-2.5 sm:px-3 py-1.5 min-h-[34px] inline-flex items-center justify-center gap-1.5 text-xs font-semibold hover:bg-[#E6C1CC]/40 hover:border-[#A84B68] transition-all shrink-0 active:scale-95 cursor-pointer ${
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
                <X className="relative w-3.5 h-3.5 text-[#A84B68]" />
              ) : (
                <span
                  aria-hidden="true"
                  className="relative w-3.5 h-3 flex flex-col justify-between py-[1px] shrink-0"
                >
                  <span className="block w-3.5 h-[1.75px] rounded-full bg-[#A84B68] animate-dulzara-menu-bar-1" />
                  <span className="block w-2.5 h-[1.75px] rounded-full bg-[#8F3B56] animate-dulzara-menu-bar-2" />
                  <span className="block w-3 h-[1.75px] rounded-full bg-[#A84B68] animate-dulzara-menu-bar-3" />
                </span>
              )}
              <span className="relative leading-none">Menú</span>
            </button>
          )}
        </div>
      </div>

      {/* Redesigned 2-Level Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="md:hidden border-t border-[#DEC0CA]/50 bg-gradient-to-b from-[#FFFDFB] via-[#FCF8FA] to-[#FBF5F7] px-3.5 sm:px-6 pt-3.5 pb-3 shadow-xl animate-in fade-in slide-in-from-top-1 duration-200">
          {mobileMenuLevel === 'root' && (
            <div className="space-y-3">
              {/* Level 1: Strictly 3 Boutique Cards */}
              <div className="grid grid-cols-2 gap-2.5">
                {/* Card 1: Todos los productos */}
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
                      ? 'bg-gradient-to-r from-[#F7ECEF] via-[#FBF5F7] to-[#FFFDFB] border-[#A84B68] shadow-md'
                      : 'bg-gradient-to-r from-[#FBF5F7] via-[#FFFDFB] to-[#FFFDFB] border-[#DEC0CA]/55 hover:border-[#A84B68] shadow-sm'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-11 h-11 rounded-xl bg-gradient-to-br from-[#BC6480] via-[#A84B68] to-[#913D58] text-white flex items-center justify-center shrink-0 shadow-sm">
                      <ShoppingBag className="w-5 h-5" strokeWidth={1.9} />
                    </span>
                    <div className="min-w-0">
                      <span className="block text-[15px] font-serif-brand font-semibold text-[#592B40] leading-tight">
                        Todos los productos
                      </span>
                      <span className="block text-[11.5px] text-[#7A4E63] mt-0.5 leading-snug">
                        Explora el catálogo completo
                      </span>
                    </div>
                  </div>
                  <span className="w-8 h-8 rounded-full bg-[#FFFDFB] border border-[#DEC0CA]/65 flex items-center justify-center text-[#A84B68] group-hover:translate-x-0.5 transition-transform shrink-0">
                    <ArrowRight className="w-4 h-4" />
                  </span>
                </a>

                {/* Card 2: Categorías */}
                <button
                  type="button"
                  onClick={() => setMobileMenuLevel('categories')}
                  className={`col-span-1 group text-left rounded-2xl border p-3.5 transition-all duration-200 active:scale-[0.98] cursor-pointer flex flex-col justify-between gap-3 ${
                    activeView === 'categories' || activeView === 'category-detail'
                      ? 'bg-[#F7ECEF] border-[#A84B68] shadow-sm'
                      : 'bg-[#FFFDFB] hover:bg-[#FBF5F7] border-[#DEC0CA]/55 hover:border-[#A84B68] shadow-xs'
                  }`}
                >
                  <div className="flex items-center justify-between w-full">
                    <span className="w-10 h-10 rounded-xl bg-[#F7ECEF] border border-[#DEC0CA]/50 text-[#A84B68] flex items-center justify-center shrink-0">
                      <LayoutGrid className="w-4.5 h-4.5" strokeWidth={1.9} />
                    </span>
                    <ChevronRight className="w-4 h-4 text-[#A84B68] group-hover:translate-x-0.5 transition-transform" />
                  </div>
                  <div className="min-w-0">
                    <span className="block text-[14px] font-serif-brand font-semibold text-[#592B40] leading-tight">
                      Categorías
                    </span>
                    <span className="block text-[11px] text-[#7A4E63] mt-0.5 leading-snug">
                      Explorar secciones
                    </span>
                  </div>
                </button>

                {/* Card 3: Marcas */}
                <button
                  type="button"
                  onClick={() => setMobileMenuLevel('brands')}
                  className={`col-span-1 group text-left rounded-2xl border p-3.5 transition-all duration-200 active:scale-[0.98] cursor-pointer flex flex-col justify-between gap-3 ${
                    activeView === 'brands' || activeView === 'brand-detail'
                      ? 'bg-[#F7ECEF] border-[#A84B68] shadow-sm'
                      : 'bg-[#FFFDFB] hover:bg-[#FBF5F7] border-[#DEC0CA]/55 hover:border-[#A84B68] shadow-xs'
                  }`}
                >
                  <div className="flex items-center justify-between w-full">
                    <span className="w-10 h-10 rounded-xl bg-[#F7ECEF] border border-[#DEC0CA]/50 text-[#A84B68] flex items-center justify-center shrink-0">
                      <Tag className="w-4.5 h-4.5" strokeWidth={1.9} />
                    </span>
                    <ChevronRight className="w-4 h-4 text-[#A84B68] group-hover:translate-x-0.5 transition-transform" />
                  </div>
                  <div className="min-w-0">
                    <span className="block text-[14px] font-serif-brand font-semibold text-[#592B40] leading-tight">
                      Marcas
                    </span>
                    <span className="block text-[11px] text-[#7A4E63] mt-0.5 leading-snug">
                      Tus favoritas
                    </span>
                  </div>
                </button>
              </div>

              {/* Subtle Boutique Delivery Footer + Discreet Admin Access */}
              <div className="pt-2.5 border-t border-[#DEC0CA]/40">
                <div className="relative min-h-[28px] px-8 flex items-center justify-center">
                  <span className="text-[11px] text-[#7A4E63] text-center leading-snug">
                    Domicilios en{' '}
                    <strong className="font-serif-brand italic font-semibold text-[#A84B68] text-[12px]">
                      Barranquilla y Soledad
                    </strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      onOpenAdmin();
                      closeMobileMenu();
                    }}
                    aria-label="Acceso interno"
                    title="Acceso interno"
                    className="absolute right-0 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full flex items-center justify-center text-[#7A4E63]/50 hover:text-[#A84B68] hover:bg-[#F7ECEF] transition-colors cursor-pointer"
                  >
                    <ShieldCheck className={`w-3.5 h-3.5 ${isAdminLoggedIn ? 'text-[#215B44]' : ''}`} />
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Level 2: Dynamic Categories & Subcategories */}
          {mobileMenuLevel === 'categories' && (
            <div className="space-y-3 animate-in fade-in slide-in-from-right-2 duration-200">
              {/* Submenu Header */}
              <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 pb-2.5 border-b border-[#DEC0CA]/45">
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuLevel('root');
                    setExpandedMobileCat(null);
                  }}
                  className="justify-self-start inline-flex items-center justify-center gap-1 px-2.5 py-1.5 -ml-1 rounded-full text-xs font-semibold text-[#A84B68] hover:text-[#8F3B56] hover:bg-[#F7ECEF] transition-colors cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4 shrink-0" />
                  <span className="leading-none">Volver</span>
                </button>
                <span className="text-sm font-serif-brand font-semibold text-[#592B40] text-center">
                  Categorías
                </span>
                <span aria-hidden="true" />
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
                className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-[#F7ECEF] hover:bg-[#E6C1CC]/40 text-xs font-semibold text-[#592B40] transition-colors"
              >
                <span className="flex items-center gap-2">
                  <LayoutGrid className="w-3.5 h-3.5 text-[#A84B68]" />
                  <span>Ver todas las categorías</span>
                </span>
                <ArrowRight className="w-3.5 h-3.5 text-[#A84B68]" />
              </a>

              {/* Dynamic Category List */}
              <div className="max-h-[56vh] overflow-y-auto pr-0.5">
                {dynamicMobileCategories.length === 0 ? (
                  <p className="text-xs text-[#7A4E63] text-center py-5">
                    No hay categorías activas en este momento.
                  </p>
                ) : (
                  <div className="rounded-2xl bg-[#FFFDFB] border border-[#DEC0CA]/50 divide-y divide-[#DEC0CA]/30 overflow-hidden shadow-xs">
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
                            isSelected ? 'bg-[#FBF5F7]' : 'bg-transparent'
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
                              <span className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#FBF5F7] to-[#F7ECEF] border border-[#DEC0CA]/45 flex items-center justify-center shrink-0 overflow-hidden">
                                {cat.imageUrl &&
                                !failedCategoryImages[`${cat.slug}:${cat.imageUrl}`] ? (
                                  <img
                                    src={cat.imageUrl}
                                    alt={`Categoría ${cat.name} en Dulzara`}
                                    loading="lazy"
                                    decoding="async"
                                    referrerPolicy="no-referrer"
                                    onError={() =>
                                      setFailedCategoryImages((prev) => ({
                                        ...prev,
                                        [`${cat.slug}:${cat.imageUrl}`]: true,
                                      }))
                                    }
                                    className="w-full h-full object-cover object-center"
                                  />
                                ) : (
                                  <Layers className="w-4 h-4 text-[#A84B68]/75" strokeWidth={1.6} />
                                )}
                              </span>
                              <span
                                className={`text-[13.5px] leading-snug truncate ${
                                  isSelected
                                    ? 'font-semibold text-[#A84B68]'
                                    : 'font-medium text-[#592B40]'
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
                                className="w-11 h-11 mr-1 rounded-xl text-[#A84B68] hover:bg-[#F7ECEF] transition-colors cursor-pointer shrink-0 flex items-center justify-center"
                              >
                                <ChevronDown
                                  className={`w-4 h-4 transition-transform duration-200 ${
                                    isExpanded ? 'rotate-180 text-[#592B40]' : ''
                                  }`}
                                />
                              </button>
                            ) : (
                              <span className="pr-3.5 text-[#A84B68]/75 pointer-events-none shrink-0">
                                <ChevronRight className="w-4 h-4" />
                              </span>
                            )}
                          </div>

                          {/* Indented Subcategories Panel */}
                          {hasSubs && isExpanded && (
                            <div className="bg-[#FBF5F7] border-t border-[#DEC0CA]/35 pl-14 pr-3.5 py-2 space-y-0.5 animate-in fade-in duration-150">
                              <a
                                href={`/categorias/${cat.slug}`}
                                onClick={(e) =>
                                  handleLinkClick(e, () => handleCategoryClick(cat.name, null))
                                }
                                className="flex items-center justify-between py-2 text-[12px] font-semibold text-[#A84B68] hover:text-[#8F3B56] transition-colors"
                              >
                                <span>Ver todo en {cat.name}</span>
                                <ArrowRight className="w-3.5 h-3.5 opacity-85" />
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
                                  className="flex items-center justify-between py-2 text-[12.5px] font-normal text-[#7A4E63] hover:text-[#A84B68] border-t border-[#DEC0CA]/30 transition-colors"
                                >
                                  <span className="truncate">{sub.name}</span>
                                  <ChevronRight className="w-3.5 h-3.5 text-[#DEC0CA] shrink-0" />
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
              <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 pb-2.5 border-b border-[#DEC0CA]/45">
                <button
                  type="button"
                  onClick={() => setMobileMenuLevel('root')}
                  className="justify-self-start inline-flex items-center justify-center gap-1 px-2.5 py-1.5 -ml-1 rounded-full text-xs font-semibold text-[#A84B68] hover:text-[#8F3B56] hover:bg-[#F7ECEF] transition-colors cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4 shrink-0" />
                  <span className="leading-none">Volver</span>
                </button>
                <span className="text-sm font-serif-brand font-semibold text-[#592B40] text-center">
                  Marcas
                </span>
                <span aria-hidden="true" />
              </div>

              {brands.length === 0 ? (
                <p className="text-xs text-[#7A4E63] text-center py-5">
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
                className="btn-dulzara-dark flex items-center justify-center gap-2 w-full min-h-[40px] px-4 py-2.5 rounded-full text-xs font-semibold"
              >
                <span className="leading-none">Explorar todas las marcas</span>
                <ArrowRight className="w-3.5 h-3.5 shrink-0" />
              </a>
            </div>
          )}
        </div>
      )}
    </header>
  );
};
