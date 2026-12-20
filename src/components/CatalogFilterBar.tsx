import React, { useMemo, useRef, useState, useEffect } from 'react';
import {
  SlidersHorizontal,
  ArrowUpDown,
  X,
  ChevronDown,
  RotateCcw,
  Check,
  Tag,
} from 'lucide-react';
import { Brand, CatalogSortOption } from '../types/store';
import { formatCOP } from '../utils/formatters';

interface CatalogFilterBarProps {
  brands: Brand[];
  selectedBrandId: string | null;
  onSelectBrand: (brandId: string | null) => void;
  minPrice: string;
  maxPrice: string;
  onChangeMinPrice: (val: string) => void;
  onChangeMaxPrice: (val: string) => void;
  sortBy: CatalogSortOption;
  onChangeSortBy: (val: CatalogSortOption) => void;
  hideBrandFilter?: boolean;
  isDiscountsActive?: boolean;
  onToggleDiscounts?: () => void;
  activeSubcategoryLabel?: string | null;
  onClearSubcategory?: () => void;
  onResetAllFilters: () => void;
}

const PRICE_PRESETS: { label: string; min: string; max: string }[] = [
  { label: 'Hasta $25.000', min: '', max: '25000' },
  { label: '$25.000 – $50.000', min: '25000', max: '50000' },
  { label: 'Más de $50.000', min: '50000', max: '' },
];

const SORT_OPTIONS: { value: CatalogSortOption; label: string }[] = [
  { value: 'all', label: 'Recomendados' },
  { value: 'price_asc', label: 'Precio: menor a mayor' },
  { value: 'price_desc', label: 'Precio: mayor a menor' },
];

export const CatalogFilterBar: React.FC<CatalogFilterBarProps> = ({
  brands,
  selectedBrandId,
  onSelectBrand,
  minPrice,
  maxPrice,
  onChangeMinPrice,
  onChangeMaxPrice,
  sortBy,
  onChangeSortBy,
  hideBrandFilter = false,
  isDiscountsActive = false,
  onToggleDiscounts,
  activeSubcategoryLabel,
  onClearSubcategory,
  onResetAllFilters,
}) => {
  const [isMobileDrawerOpen, setIsMobileDrawerOpen] = useState(false);
  const [isDesktopPanelOpen, setIsDesktopPanelOpen] = useState(false);
  const desktopPanelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        desktopPanelRef.current &&
        !desktopPanelRef.current.contains(e.target as Node)
      ) {
        setIsDesktopPanelOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (isDesktopPanelOpen) setIsDesktopPanelOpen(false);
        if (isMobileDrawerOpen) setIsMobileDrawerOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isDesktopPanelOpen, isMobileDrawerOpen]);

  useEffect(() => {
    if (!isMobileDrawerOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isMobileDrawerOpen]);

  const selectedBrand = useMemo(
    () => (selectedBrandId ? brands.find((b) => b.id === selectedBrandId) || null : null),
    [brands, selectedBrandId]
  );

  const hasPriceFilter = Boolean(minPrice.trim() || maxPrice.trim());

  // Unified count for the Filtrar button badge
  const desktopPanelFilterCount = useMemo(() => {
    let count = 0;
    if (hasPriceFilter) count += 1;
    if (isDiscountsActive) count += 1;
    return count;
  }, [hasPriceFilter, isDiscountsActive]);

  const mobileDrawerFilterCount = useMemo(() => {
    let count = desktopPanelFilterCount;
    if (!hideBrandFilter && selectedBrandId) count += 1;
    return count;
  }, [desktopPanelFilterCount, hideBrandFilter, selectedBrandId]);

  const activeChipCount = useMemo(() => {
    let count = mobileDrawerFilterCount;
    if (activeSubcategoryLabel) count += 1;
    return count;
  }, [mobileDrawerFilterCount, activeSubcategoryLabel]);

  const priceChipLabel = useMemo(() => {
    const minNum = Number(minPrice);
    const maxNum = Number(maxPrice);
    if (minPrice && maxPrice && Number.isFinite(minNum) && Number.isFinite(maxNum)) {
      return `${formatCOP(minNum)} – ${formatCOP(maxNum)}`;
    }
    if (minPrice && Number.isFinite(minNum)) {
      return `Desde ${formatCOP(minNum)}`;
    }
    if (maxPrice && Number.isFinite(maxNum)) {
      return `Hasta ${formatCOP(maxNum)}`;
    }
    return 'Rango de precio';
  }, [minPrice, maxPrice]);

  const applyPricePreset = (min: string, max: string) => {
    const isSame = minPrice === min && maxPrice === max;
    onChangeMinPrice(isSame ? '' : min);
    onChangeMaxPrice(isSame ? '' : max);
  };

  const handleTogglePriceSort = (direction: 'price_asc' | 'price_desc') => {
    if (sortBy === direction) {
      onChangeSortBy('all');
    } else {
      onChangeSortBy(direction);
    }
  };

  return (
    <div className="space-y-2.5">
      {/* Desktop & Tablet Landscape Toolbar: Filtrar + Brand on Left, Sort Selector on Right */}
      <div className="hidden md:flex items-center justify-between gap-4 pb-3 border-b border-[#DEC0CA]/45">
        <div className="flex flex-wrap items-center gap-2">
          {/* Unified Desktop Filter Panel Trigger */}
          <div className="relative" ref={desktopPanelRef}>
            <button
              type="button"
              onClick={() => setIsDesktopPanelOpen((v) => !v)}
              aria-expanded={isDesktopPanelOpen}
              className={`inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-full text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                desktopPanelFilterCount > 0 || isDesktopPanelOpen
                  ? 'bg-[#F7ECEF] border-[#A84B68] text-[#592B40]'
                  : 'bg-[#FFFDFB] border-[#DEC0CA]/60 text-[#592B40] hover:bg-[#F7ECEF] hover:border-[#A84B68]'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-[#A84B68] shrink-0" />
              <span className="leading-none">Filtrar</span>
              {desktopPanelFilterCount > 0 && (
                <span className="w-4 h-4 rounded-full bg-[#A84B68] text-white text-[10px] font-bold leading-none flex items-center justify-center tabular-nums">
                  {desktopPanelFilterCount}
                </span>
              )}
              <ChevronDown
                className={`w-3.5 h-3.5 text-[#A84B68] shrink-0 transition-transform duration-200 ${
                  isDesktopPanelOpen ? 'rotate-180' : ''
                }`}
              />
            </button>

            {isDesktopPanelOpen && (
              <div className="absolute left-0 top-full mt-2 w-80 rounded-2xl bg-[#FFFDFB] border border-[#DEC0CA]/60 shadow-xl p-4 z-30 space-y-4 animate-in fade-in slide-in-from-top-1 duration-150">
                {/* 1. Discounts Option */}
                {onToggleDiscounts && (
                  <div className="pb-3.5 border-b border-[#DEC0CA]/35">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-[#7A4E63] mb-2">
                      Promociones
                    </p>
                    <button
                      type="button"
                      onClick={onToggleDiscounts}
                      role="switch"
                      aria-checked={isDiscountsActive}
                      className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                        isDiscountsActive
                          ? 'bg-[#F7ECEF] border-[#A84B68] text-[#592B40]'
                          : 'bg-[#FFFDFB] border-[#DEC0CA]/55 text-[#7A4E63] hover:bg-[#FBF5F7] hover:border-[#A84B68]/70'
                      }`}
                    >
                      <span className="inline-flex items-center gap-2 text-xs font-medium">
                        <Tag className="w-3.5 h-3.5 text-[#A84B68] shrink-0" />
                        <span>Solo productos con descuento</span>
                      </span>
                      <span
                        className={`w-5 h-5 rounded-md flex items-center justify-center border transition-colors shrink-0 ${
                          isDiscountsActive
                            ? 'bg-[#A84B68] border-[#A84B68] text-white'
                            : 'bg-[#FFFDFB] border-[#DEC0CA]/70'
                        }`}
                      >
                        {isDiscountsActive && <Check className="w-3.5 h-3.5" strokeWidth={2.5} />}
                      </span>
                    </button>
                  </div>
                )}

                {/* 2. Price Range */}
                <div className="pb-3.5 border-b border-[#DEC0CA]/35">
                  <div className="flex items-center justify-between mb-2">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-[#7A4E63]">
                      Rango de precio (COP)
                    </p>
                    {hasPriceFilter && (
                      <button
                        type="button"
                        onClick={() => {
                          onChangeMinPrice('');
                          onChangeMaxPrice('');
                        }}
                        className="text-[11px] font-semibold text-[#A84B68] hover:text-[#8F3B56] hover:underline cursor-pointer"
                      >
                        Limpiar
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-2 mb-2.5">
                    <div>
                      <label className="block text-[10px] text-[#7A4E63] mb-1">Mínimo</label>
                      <input
                        type="number"
                        min={0}
                        step={1000}
                        value={minPrice}
                        onChange={(e) => onChangeMinPrice(e.target.value)}
                        placeholder="0"
                        className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-[#DEC0CA]/60 bg-[#FFFDFB] text-[#592B40] placeholder:text-[#7A4E63]/70 focus:outline-none focus:border-[#A84B68]"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-[#7A4E63] mb-1">Máximo</label>
                      <input
                        type="number"
                        min={0}
                        step={1000}
                        value={maxPrice}
                        onChange={(e) => onChangeMaxPrice(e.target.value)}
                        placeholder="Sin límite"
                        className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-[#DEC0CA]/60 bg-[#FFFDFB] text-[#592B40] placeholder:text-[#7A4E63]/70 focus:outline-none focus:border-[#A84B68]"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {PRICE_PRESETS.map((preset) => {
                      const active = minPrice === preset.min && maxPrice === preset.max;
                      return (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() => applyPricePreset(preset.min, preset.max)}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors cursor-pointer ${
                            active
                              ? 'bg-[#A84B68] border-[#A84B68] text-white'
                              : 'bg-[#FFFDFB] border-[#DEC0CA]/55 text-[#7A4E63] hover:bg-[#F7ECEF] hover:border-[#A84B68] hover:text-[#592B40]'
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 3. Synchronized Price Sort */}
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[#7A4E63] mb-2">
                    Ordenar por precio
                  </p>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleTogglePriceSort('price_asc')}
                      className={`px-2.5 py-2 rounded-xl text-[11px] font-medium border transition-colors cursor-pointer text-center ${
                        sortBy === 'price_asc'
                          ? 'bg-[#A84B68] border-[#A84B68] text-white'
                          : 'bg-[#FFFDFB] border-[#DEC0CA]/55 text-[#7A4E63] hover:bg-[#F7ECEF] hover:border-[#A84B68] hover:text-[#592B40]'
                      }`}
                    >
                      Menor a mayor
                    </button>
                    <button
                      type="button"
                      onClick={() => handleTogglePriceSort('price_desc')}
                      className={`px-2.5 py-2 rounded-xl text-[11px] font-medium border transition-colors cursor-pointer text-center ${
                        sortBy === 'price_desc'
                          ? 'bg-[#A84B68] border-[#A84B68] text-white'
                          : 'bg-[#FFFDFB] border-[#DEC0CA]/55 text-[#7A4E63] hover:bg-[#F7ECEF] hover:border-[#A84B68] hover:text-[#592B40]'
                      }`}
                    >
                      Mayor a menor
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Brand filter */}
          {!hideBrandFilter && brands.length > 0 && (
            <div className="relative">
              <select
                aria-label="Filtrar por marca"
                value={selectedBrandId || ''}
                onChange={(e) => onSelectBrand(e.target.value || null)}
                className={`appearance-none pl-3.5 pr-8 py-2 rounded-full text-xs font-medium border transition-colors cursor-pointer focus:outline-none focus:border-[#A84B68] ${
                  selectedBrandId
                    ? 'bg-[#F7ECEF] border-[#A84B68] text-[#592B40]'
                    : 'bg-[#FFFDFB] border-[#DEC0CA]/60 text-[#592B40] hover:bg-[#F7ECEF] hover:border-[#A84B68]'
                }`}
              >
                <option value="">Todas las marcas</option>
                {brands.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
              <ChevronDown className="w-3.5 h-3.5 text-[#A84B68] absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            </div>
          )}
        </div>

        {/* Right: Synchronized Sort Selector */}
        <div className="relative shrink-0">
          <ArrowUpDown className="w-3.5 h-3.5 text-[#A84B68] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <select
            aria-label="Ordenar productos"
            value={sortBy}
            onChange={(e) => onChangeSortBy(e.target.value as CatalogSortOption)}
            className="appearance-none pl-8 pr-8 py-2 rounded-full text-xs font-medium bg-[#FFFDFB] border border-[#DEC0CA]/60 text-[#592B40] hover:bg-[#F7ECEF] hover:border-[#A84B68] focus:outline-none focus:border-[#A84B68] cursor-pointer"
          >
            {SORT_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
          <ChevronDown className="w-3.5 h-3.5 text-[#A84B68] absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        </div>
      </div>

      {/* Mobile Compact 1-Row Controls */}
      <div className="flex md:hidden items-center justify-between gap-2.5 pb-2.5 border-b border-[#DEC0CA]/45">
        <button
          type="button"
          onClick={() => setIsMobileDrawerOpen(true)}
          className={`inline-flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[38px] rounded-full text-xs font-semibold border transition-colors cursor-pointer shrink-0 ${
            mobileDrawerFilterCount > 0
              ? 'bg-[#F7ECEF] border-[#A84B68] text-[#592B40]'
              : 'bg-[#FFFDFB] border-[#DEC0CA]/60 text-[#592B40]'
          }`}
        >
          <SlidersHorizontal className="w-3.5 h-3.5 text-[#A84B68] shrink-0" />
          <span className="leading-none">Filtrar</span>
          {mobileDrawerFilterCount > 0 && (
            <span className="w-4 h-4 rounded-full bg-[#A84B68] text-white text-[10px] font-bold leading-none flex items-center justify-center tabular-nums">
              {mobileDrawerFilterCount}
            </span>
          )}
        </button>

        <div className="relative flex-1 max-w-[205px]">
          <ArrowUpDown className="w-3.5 h-3.5 text-[#A84B68] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <select
            aria-label="Ordenar productos"
            value={sortBy}
            onChange={(e) => onChangeSortBy(e.target.value as CatalogSortOption)}
            className="w-full appearance-none pl-8 pr-7 py-2 min-h-[38px] rounded-full text-xs font-medium bg-[#FFFDFB] border border-[#DEC0CA]/60 text-[#592B40] focus:outline-none focus:border-[#A84B68] cursor-pointer truncate"
          >
            {SORT_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
          <ChevronDown className="w-3.5 h-3.5 text-[#A84B68] absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        </div>
      </div>

      {/* Active Filter Chips */}
      {activeChipCount > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-xs pt-0.5">
          {isDiscountsActive && onToggleDiscounts && (
            <button
              type="button"
              onClick={onToggleDiscounts}
              className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-full bg-[#F7ECEF] border border-[#A84B68]/55 text-[#A84B68] font-semibold hover:bg-[#E6C1CC]/35 cursor-pointer"
            >
              <span className="leading-none">Solo descuentos</span>
              <X className="w-3 h-3 text-[#A84B68] shrink-0" />
            </button>
          )}
          {activeSubcategoryLabel && onClearSubcategory && (
            <button
              type="button"
              onClick={onClearSubcategory}
              className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-full bg-[#F7ECEF] border border-[#DEC0CA]/65 text-[#592B40] font-medium hover:border-[#A84B68] cursor-pointer"
            >
              <span className="leading-none">{activeSubcategoryLabel}</span>
              <X className="w-3 h-3 text-[#A84B68] shrink-0" />
            </button>
          )}
          {!hideBrandFilter && selectedBrand && (
            <button
              type="button"
              onClick={() => onSelectBrand(null)}
              className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-full bg-[#F7ECEF] border border-[#DEC0CA]/65 text-[#592B40] font-medium hover:border-[#A84B68] cursor-pointer"
            >
              <span className="leading-none">Marca: {selectedBrand.name}</span>
              <X className="w-3 h-3 text-[#A84B68] shrink-0" />
            </button>
          )}
          {hasPriceFilter && (
            <button
              type="button"
              onClick={() => {
                onChangeMinPrice('');
                onChangeMaxPrice('');
              }}
              className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-full bg-[#F7ECEF] border border-[#DEC0CA]/65 text-[#592B40] font-medium hover:border-[#A84B68] cursor-pointer"
            >
              <span className="leading-none">{priceChipLabel}</span>
              <X className="w-3 h-3 text-[#A84B68] shrink-0" />
            </button>
          )}

          <button
            type="button"
            onClick={onResetAllFilters}
            className="inline-flex items-center justify-center gap-1 px-2 py-1 text-xs font-semibold text-[#A84B68] hover:text-[#8F3B56] cursor-pointer"
          >
            <RotateCcw className="w-3 h-3 shrink-0" />
            <span className="leading-none">Limpiar</span>
          </button>
        </div>
      )}

      {/* Mobile Filter Drawer */}
      {isMobileDrawerOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Filtrar catálogo"
          className="fixed inset-0 z-50 md:hidden flex justify-end bg-[#592B40]/40 backdrop-blur-xs animate-in fade-in duration-200"
        >
          <div
            className="fixed inset-0"
            onClick={() => setIsMobileDrawerOpen(false)}
            aria-hidden="true"
          />
          <div className="relative z-10 w-full max-w-sm bg-[#FFFDFB] h-full flex flex-col shadow-2xl border-l border-[#DEC0CA]/55 animate-in slide-in-from-right duration-300">
            <div className="px-5 py-4 border-b border-[#DEC0CA]/40 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <SlidersHorizontal className="w-4 h-4 text-[#A84B68]" />
                <h3 className="font-serif-brand text-lg font-semibold text-[#592B40]">
                  Filtrar catálogo
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsMobileDrawerOpen(false)}
                aria-label="Cerrar filtros"
                className="p-2 rounded-full text-[#7A4E63] hover:text-[#592B40] hover:bg-[#F7ECEF] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-6">
              {/* Discounts Option */}
              {onToggleDiscounts && (
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-[#7A4E63] mb-2.5">
                    Promociones
                  </p>
                  <button
                    type="button"
                    onClick={onToggleDiscounts}
                    role="switch"
                    aria-checked={isDiscountsActive}
                    className={`w-full flex items-center justify-between gap-3 px-3.5 py-3 rounded-xl border text-left transition-colors cursor-pointer ${
                      isDiscountsActive
                        ? 'bg-[#F7ECEF] border-[#A84B68] text-[#592B40]'
                        : 'bg-[#FFFDFB] border-[#DEC0CA]/60 text-[#7A4E63]'
                    }`}
                  >
                    <span className="inline-flex items-center gap-2 text-xs font-semibold">
                      <Tag className="w-4 h-4 text-[#A84B68] shrink-0" />
                      <span>Solo productos con descuento</span>
                    </span>
                    <span
                      className={`w-5 h-5 rounded-md flex items-center justify-center border transition-colors shrink-0 ${
                        isDiscountsActive
                          ? 'bg-[#A84B68] border-[#A84B68] text-white'
                          : 'bg-[#FFFDFB] border-[#DEC0CA]/70'
                      }`}
                    >
                      {isDiscountsActive && <Check className="w-3.5 h-3.5" strokeWidth={2.5} />}
                    </span>
                  </button>
                </div>
              )}

              {/* Brand */}
              {!hideBrandFilter && brands.length > 0 && (
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-[#7A4E63] mb-2.5">
                    Marca
                  </p>
                  <select
                    value={selectedBrandId || ''}
                    onChange={(e) => onSelectBrand(e.target.value || null)}
                    className="w-full px-3.5 py-2.5 rounded-xl text-xs font-medium bg-[#FFFDFB] border border-[#DEC0CA]/60 text-[#592B40] focus:outline-none focus:border-[#A84B68]"
                  >
                    <option value="">Todas las marcas</option>
                    {brands.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Price Range */}
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-[#7A4E63] mb-2.5">
                  Rango de precio (COP)
                </p>
                <div className="grid grid-cols-2 gap-2.5 mb-3">
                  <div>
                    <label className="block text-[11px] text-[#7A4E63] mb-1">Mínimo</label>
                    <input
                      type="number"
                      min={0}
                      step={1000}
                      value={minPrice}
                      onChange={(e) => onChangeMinPrice(e.target.value)}
                      placeholder="0"
                      className="w-full px-3 py-2.5 text-xs rounded-xl border border-[#DEC0CA]/60 bg-[#FFFDFB] text-[#592B40] placeholder:text-[#7A4E63]/70 focus:outline-none focus:border-[#A84B68]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-[#7A4E63] mb-1">Máximo</label>
                    <input
                      type="number"
                      min={0}
                      step={1000}
                      value={maxPrice}
                      onChange={(e) => onChangeMaxPrice(e.target.value)}
                      placeholder="Sin límite"
                      className="w-full px-3 py-2.5 text-xs rounded-xl border border-[#DEC0CA]/60 bg-[#FFFDFB] text-[#592B40] placeholder:text-[#7A4E63]/70 focus:outline-none focus:border-[#A84B68]"
                    />
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  {PRICE_PRESETS.map((preset) => {
                    const active = minPrice === preset.min && maxPrice === preset.max;
                    return (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => applyPricePreset(preset.min, preset.max)}
                        className={`px-3 py-2 rounded-xl text-xs font-medium border transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#A84B68] border-[#A84B68] text-white'
                            : 'bg-[#FFFDFB] border-[#DEC0CA]/55 text-[#7A4E63] hover:bg-[#F7ECEF]'
                        }`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Synchronized Price Sort */}
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-[#7A4E63] mb-2.5">
                  Ordenar por precio
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => handleTogglePriceSort('price_asc')}
                    className={`px-3 py-2.5 rounded-xl text-xs font-medium border transition-colors cursor-pointer text-center ${
                      sortBy === 'price_asc'
                        ? 'bg-[#A84B68] border-[#A84B68] text-white'
                        : 'bg-[#FFFDFB] border-[#DEC0CA]/60 text-[#7A4E63] hover:bg-[#F7ECEF]'
                    }`}
                  >
                    Menor a mayor
                  </button>
                  <button
                    type="button"
                    onClick={() => handleTogglePriceSort('price_desc')}
                    className={`px-3 py-2.5 rounded-xl text-xs font-medium border transition-colors cursor-pointer text-center ${
                      sortBy === 'price_desc'
                        ? 'bg-[#A84B68] border-[#A84B68] text-white'
                        : 'bg-[#FFFDFB] border-[#DEC0CA]/60 text-[#7A4E63] hover:bg-[#F7ECEF]'
                    }`}
                  >
                    Mayor a menor
                  </button>
                </div>
              </div>
            </div>

            <div className="px-5 py-4 border-t border-[#DEC0CA]/40 bg-[#FFFDFB] flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => {
                  onResetAllFilters();
                  setIsMobileDrawerOpen(false);
                }}
                className="btn-dulzara-secondary inline-flex items-center justify-center min-h-[40px] px-4 py-2.5 rounded-full text-xs font-semibold leading-none cursor-pointer"
              >
                Limpiar
              </button>
              <button
                type="button"
                onClick={() => setIsMobileDrawerOpen(false)}
                className="btn-dulzara-primary flex-1 inline-flex items-center justify-center min-h-[40px] px-4 py-2.5 rounded-full text-xs font-semibold leading-none cursor-pointer"
              >
                Ver resultados
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
