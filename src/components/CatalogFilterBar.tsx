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
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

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
      <div className="hidden md:flex items-center justify-between gap-4 pb-3 border-b border-[#E8BFCB]/45">
        <div className="flex flex-wrap items-center gap-2">
          {/* Unified Desktop Filter Panel Trigger */}
          <div className="relative" ref={desktopPanelRef}>
            <button
              type="button"
              onClick={() => setIsDesktopPanelOpen((v) => !v)}
              aria-expanded={isDesktopPanelOpen}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-full text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                desktopPanelFilterCount > 0 || isDesktopPanelOpen
                  ? 'bg-[#FDF4F6] border-[#B9788B]/85 text-[#382A30]'
                  : 'bg-white border-[#E8BFCB]/70 text-[#382A30] hover:border-[#B9788B]/75'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-[#9A5A6D]" />
              <span>Filtrar</span>
              {desktopPanelFilterCount > 0 && (
                <span className="w-4 h-4 rounded-full bg-[#382A30] text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                  {desktopPanelFilterCount}
                </span>
              )}
              <ChevronDown
                className={`w-3.5 h-3.5 text-[#9A5A6D] transition-transform duration-200 ${
                  isDesktopPanelOpen ? 'rotate-180' : ''
                }`}
              />
            </button>

            {isDesktopPanelOpen && (
              <div className="absolute left-0 top-full mt-2 w-80 rounded-2xl bg-[#FFFDF9] border border-[#E8BFCB] shadow-xl p-4 z-30 space-y-4">
                {/* 1. Discounts Option */}
                {onToggleDiscounts && (
                  <div className="pb-3.5 border-b border-[#F4E3E8]">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-[#8B747E] mb-2">
                      Promociones
                    </p>
                    <button
                      type="button"
                      onClick={onToggleDiscounts}
                      role="switch"
                      aria-checked={isDiscountsActive}
                      className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                        isDiscountsActive
                          ? 'bg-[#FDF4F6] border-[#B9788B] text-[#382A30]'
                          : 'bg-white border-[#E8BFCB]/75 text-[#5C4952] hover:border-[#B9788B]/70'
                      }`}
                    >
                      <span className="inline-flex items-center gap-2 text-xs font-medium">
                        <Tag className="w-3.5 h-3.5 text-[#B9788B] shrink-0" />
                        <span>Solo productos con descuento</span>
                      </span>
                      <span
                        className={`w-5 h-5 rounded-md flex items-center justify-center border transition-colors shrink-0 ${
                          isDiscountsActive
                            ? 'bg-[#B9788B] border-[#B9788B] text-white'
                            : 'bg-white border-[#D9BAC4]'
                        }`}
                      >
                        {isDiscountsActive && <Check className="w-3.5 h-3.5" strokeWidth={2.5} />}
                      </span>
                    </button>
                  </div>
                )}

                {/* 2. Price Range */}
                <div className="pb-3.5 border-b border-[#F4E3E8]">
                  <div className="flex items-center justify-between mb-2">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-[#8B747E]">
                      Rango de precio (COP)
                    </p>
                    {hasPriceFilter && (
                      <button
                        type="button"
                        onClick={() => {
                          onChangeMinPrice('');
                          onChangeMaxPrice('');
                        }}
                        className="text-[11px] font-medium text-[#B9788B] hover:underline cursor-pointer"
                      >
                        Limpiar
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-2 mb-2.5">
                    <div>
                      <label className="block text-[10px] text-[#8B747E] mb-1">Mínimo</label>
                      <input
                        type="number"
                        min={0}
                        step={1000}
                        value={minPrice}
                        onChange={(e) => onChangeMinPrice(e.target.value)}
                        placeholder="0"
                        className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-[#E8BFCB] bg-white text-[#382A30] focus:outline-none focus:border-[#B9788B]"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-[#8B747E] mb-1">Máximo</label>
                      <input
                        type="number"
                        min={0}
                        step={1000}
                        value={maxPrice}
                        onChange={(e) => onChangeMaxPrice(e.target.value)}
                        placeholder="Sin límite"
                        className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-[#E8BFCB] bg-white text-[#382A30] focus:outline-none focus:border-[#B9788B]"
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
                              ? 'bg-[#382A30] border-[#382A30] text-white'
                              : 'bg-white border-[#F0D9E0] text-[#6B5860] hover:border-[#B9788B]'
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
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[#8B747E] mb-2">
                    Ordenar por precio
                  </p>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleTogglePriceSort('price_asc')}
                      className={`px-2.5 py-2 rounded-xl text-[11px] font-medium border transition-colors cursor-pointer text-center ${
                        sortBy === 'price_asc'
                          ? 'bg-[#382A30] border-[#382A30] text-white'
                          : 'bg-white border-[#E8BFCB]/75 text-[#5C4952] hover:border-[#B9788B]'
                      }`}
                    >
                      Menor a mayor
                    </button>
                    <button
                      type="button"
                      onClick={() => handleTogglePriceSort('price_desc')}
                      className={`px-2.5 py-2 rounded-xl text-[11px] font-medium border transition-colors cursor-pointer text-center ${
                        sortBy === 'price_desc'
                          ? 'bg-[#382A30] border-[#382A30] text-white'
                          : 'bg-white border-[#E8BFCB]/75 text-[#5C4952] hover:border-[#B9788B]'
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
                className={`appearance-none pl-3.5 pr-8 py-2 rounded-full text-xs font-medium border transition-colors cursor-pointer focus:outline-none focus:border-[#B9788B] ${
                  selectedBrandId
                    ? 'bg-[#FDF4F6] border-[#B9788B]/80 text-[#382A30]'
                    : 'bg-white border-[#E8BFCB]/65 text-[#5C4952] hover:border-[#B9788B]/70'
                }`}
              >
                <option value="">Todas las marcas</option>
                {brands.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
              <ChevronDown className="w-3.5 h-3.5 text-[#9A5A6D] absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            </div>
          )}
        </div>

        {/* Right: Synchronized Sort Selector (Recomendados, Precio asc/desc, Descuentos) */}
        <div className="relative shrink-0">
          <ArrowUpDown className="w-3.5 h-3.5 text-[#9A5A6D] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <select
            aria-label="Ordenar productos"
            value={sortBy}
            onChange={(e) => onChangeSortBy(e.target.value as CatalogSortOption)}
            className="appearance-none pl-8 pr-8 py-2 rounded-full text-xs font-medium bg-white border border-[#E8BFCB]/65 text-[#382A30] hover:border-[#B9788B]/70 focus:outline-none focus:border-[#B9788B] cursor-pointer"
          >
            {SORT_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
          <ChevronDown className="w-3.5 h-3.5 text-[#9A5A6D] absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        </div>
      </div>

      {/* Mobile Compact 1-Row Controls: Clean Filtrar on Left, Synchronized Sort on Right */}
      <div className="flex md:hidden items-center justify-between gap-2.5 pb-2.5 border-b border-[#E8BFCB]/45">
        <button
          type="button"
          onClick={() => setIsMobileDrawerOpen(true)}
          className={`inline-flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[38px] rounded-full text-xs font-semibold border transition-colors cursor-pointer shrink-0 ${
            mobileDrawerFilterCount > 0
              ? 'bg-[#FDF4F6] border-[#B9788B] text-[#382A30]'
              : 'bg-white border-[#E8BFCB]/80 text-[#382A30]'
          }`}
        >
          <SlidersHorizontal className="w-3.5 h-3.5 text-[#9A5A6D]" />
          <span>Filtrar</span>
          {mobileDrawerFilterCount > 0 && (
            <span className="w-4 h-4 rounded-full bg-[#382A30] text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
              {mobileDrawerFilterCount}
            </span>
          )}
        </button>

        <div className="relative flex-1 max-w-[205px]">
          <ArrowUpDown className="w-3.5 h-3.5 text-[#9A5A6D] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <select
            aria-label="Ordenar productos"
            value={sortBy}
            onChange={(e) => onChangeSortBy(e.target.value as CatalogSortOption)}
            className="w-full appearance-none pl-8 pr-7 py-2 min-h-[38px] rounded-full text-xs font-medium bg-white border border-[#E8BFCB]/80 text-[#382A30] focus:outline-none focus:border-[#B9788B] cursor-pointer truncate"
          >
            {SORT_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
          <ChevronDown className="w-3.5 h-3.5 text-[#9A5A6D] absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        </div>
      </div>

      {/* Active Filter Chips (shown only when a filter is active) */}
      {activeChipCount > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-xs pt-0.5">
          {isDiscountsActive && onToggleDiscounts && (
            <button
              type="button"
              onClick={onToggleDiscounts}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#FDF4F6] border border-[#B9788B]/60 text-[#8E4C60] font-medium hover:bg-[#F7E5E9] cursor-pointer"
            >
              <span>Solo descuentos</span>
              <X className="w-3 h-3 text-[#9A5A6D]" />
            </button>
          )}
          {activeSubcategoryLabel && onClearSubcategory && (
            <button
              type="button"
              onClick={onClearSubcategory}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#FDF4F6] border border-[#E8BFCB]/80 text-[#382A30] font-medium hover:bg-[#F7E5E9] cursor-pointer"
            >
              <span>{activeSubcategoryLabel}</span>
              <X className="w-3 h-3 text-[#9A5A6D]" />
            </button>
          )}
          {!hideBrandFilter && selectedBrand && (
            <button
              type="button"
              onClick={() => onSelectBrand(null)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#FDF4F6] border border-[#E8BFCB]/80 text-[#382A30] font-medium hover:bg-[#F7E5E9] cursor-pointer"
            >
              <span>Marca: {selectedBrand.name}</span>
              <X className="w-3 h-3 text-[#9A5A6D]" />
            </button>
          )}
          {hasPriceFilter && (
            <button
              type="button"
              onClick={() => {
                onChangeMinPrice('');
                onChangeMaxPrice('');
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#FDF4F6] border border-[#E8BFCB]/80 text-[#382A30] font-medium hover:bg-[#F7E5E9] cursor-pointer"
            >
              <span>{priceChipLabel}</span>
              <X className="w-3 h-3 text-[#9A5A6D]" />
            </button>
          )}

          <button
            type="button"
            onClick={onResetAllFilters}
            className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-[#9A5A6D] hover:text-[#382A30] cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            Limpiar
          </button>
        </div>
      )}

      {/* Mobile Filter Drawer: Brand, Discounts Toggle, Price Range, and Synchronized Price Sort */}
      {isMobileDrawerOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex justify-end bg-[#382A30]/45 backdrop-blur-xs">
          <div
            className="fixed inset-0"
            onClick={() => setIsMobileDrawerOpen(false)}
            aria-hidden="true"
          />
          <div className="relative z-10 w-full max-w-sm bg-[#FFFDF9] h-full flex flex-col shadow-2xl border-l border-[#F0D9E0]">
            <div className="px-5 py-4 border-b border-[#F4E3E8] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <SlidersHorizontal className="w-4 h-4 text-[#B9788B]" />
                <h3 className="font-serif-brand text-lg font-semibold text-[#382A30]">
                  Filtrar catálogo
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsMobileDrawerOpen(false)}
                aria-label="Cerrar filtros"
                className="p-2 rounded-full text-[#8B747E] hover:bg-[#F7E5E9]/70 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-6">
              {/* Discounts Option */}
              {onToggleDiscounts && (
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-[#8B747E] mb-2.5">
                    Promociones
                  </p>
                  <button
                    type="button"
                    onClick={onToggleDiscounts}
                    role="switch"
                    aria-checked={isDiscountsActive}
                    className={`w-full flex items-center justify-between gap-3 px-3.5 py-3 rounded-xl border text-left transition-colors cursor-pointer ${
                      isDiscountsActive
                        ? 'bg-[#FDF4F6] border-[#B9788B] text-[#382A30]'
                        : 'bg-white border-[#E8BFCB] text-[#5C4952]'
                    }`}
                  >
                    <span className="inline-flex items-center gap-2 text-xs font-semibold">
                      <Tag className="w-4 h-4 text-[#B9788B] shrink-0" />
                      <span>Solo productos con descuento</span>
                    </span>
                    <span
                      className={`w-5 h-5 rounded-md flex items-center justify-center border transition-colors shrink-0 ${
                        isDiscountsActive
                          ? 'bg-[#B9788B] border-[#B9788B] text-white'
                          : 'bg-white border-[#D9BAC4]'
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
                  <p className="text-xs font-semibold uppercase tracking-wider text-[#8B747E] mb-2.5">
                    Marca
                  </p>
                  <select
                    value={selectedBrandId || ''}
                    onChange={(e) => onSelectBrand(e.target.value || null)}
                    className="w-full px-3.5 py-2.5 rounded-xl text-xs font-medium bg-white border border-[#E8BFCB] text-[#382A30] focus:outline-none focus:border-[#B9788B]"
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
                <p className="text-xs font-semibold uppercase tracking-wider text-[#8B747E] mb-2.5">
                  Rango de precio (COP)
                </p>
                <div className="grid grid-cols-2 gap-2.5 mb-3">
                  <div>
                    <label className="block text-[11px] text-[#8B747E] mb-1">Mínimo</label>
                    <input
                      type="number"
                      min={0}
                      step={1000}
                      value={minPrice}
                      onChange={(e) => onChangeMinPrice(e.target.value)}
                      placeholder="0"
                      className="w-full px-3 py-2.5 text-xs rounded-xl border border-[#E8BFCB] bg-white text-[#382A30] focus:outline-none focus:border-[#B9788B]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-[#8B747E] mb-1">Máximo</label>
                    <input
                      type="number"
                      min={0}
                      step={1000}
                      value={maxPrice}
                      onChange={(e) => onChangeMaxPrice(e.target.value)}
                      placeholder="Sin límite"
                      className="w-full px-3 py-2.5 text-xs rounded-xl border border-[#E8BFCB] bg-white text-[#382A30] focus:outline-none focus:border-[#B9788B]"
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
                            ? 'bg-[#382A30] border-[#382A30] text-white'
                            : 'bg-white border-[#F0D9E0] text-[#5C4952]'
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
                <p className="text-xs font-semibold uppercase tracking-wider text-[#8B747E] mb-2.5">
                  Ordenar por precio
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => handleTogglePriceSort('price_asc')}
                    className={`px-3 py-2.5 rounded-xl text-xs font-medium border transition-colors cursor-pointer text-center ${
                      sortBy === 'price_asc'
                        ? 'bg-[#382A30] border-[#382A30] text-white'
                        : 'bg-white border-[#E8BFCB] text-[#5C4952]'
                    }`}
                  >
                    Menor a mayor
                  </button>
                  <button
                    type="button"
                    onClick={() => handleTogglePriceSort('price_desc')}
                    className={`px-3 py-2.5 rounded-xl text-xs font-medium border transition-colors cursor-pointer text-center ${
                      sortBy === 'price_desc'
                        ? 'bg-[#382A30] border-[#382A30] text-white'
                        : 'bg-white border-[#E8BFCB] text-[#5C4952]'
                    }`}
                  >
                    Mayor a menor
                  </button>
                </div>
              </div>
            </div>

            <div className="px-5 py-4 border-t border-[#F4E3E8] bg-white flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => {
                  onResetAllFilters();
                  setIsMobileDrawerOpen(false);
                }}
                className="px-4 py-2.5 rounded-full border border-[#E8BFCB] text-xs font-semibold text-[#6B5860] cursor-pointer"
              >
                Limpiar
              </button>
              <button
                type="button"
                onClick={() => setIsMobileDrawerOpen(false)}
                className="flex-1 px-4 py-2.5 rounded-full bg-[#382A30] text-white text-xs font-semibold cursor-pointer"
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
