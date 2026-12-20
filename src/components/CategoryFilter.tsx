import React, { useRef, useState, useLayoutEffect, useEffect, useCallback, useMemo } from 'react';
import { CategoryItem, OFFICIAL_CATEGORIES } from '../types/store';

interface CategoryFilterProps {
  activeCategory: string | null;
  onSelectCategory: (category: string | null) => void;
  categoryCounts: Record<string, number>;
  availableCategories?: string[];
  categoryItems?: CategoryItem[];
  activeSubcategory?: string | null;
  onSelectSubcategory?: (subcategory: string | null) => void;
  subcategoryCounts?: Record<string, number>;
}

export const CategoryFilter: React.FC<CategoryFilterProps> = ({
  activeCategory,
  onSelectCategory,
  categoryCounts,
  availableCategories,
  categoryItems,
  activeSubcategory = null,
  onSelectSubcategory,
  subcategoryCounts = {},
}) => {
  const scrollWrapperRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const buttonRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const [pillStyle, setPillStyle] = useState<{
    left: number;
    width: number;
    ready: boolean;
  }>({ left: 0, width: 0, ready: false });

  const activeCategoryObj = useMemo(() => {
    if (!activeCategory || !categoryItems) return null;
    return (
      categoryItems.find(
        (c) => c.name.trim().toLowerCase() === activeCategory.trim().toLowerCase()
      ) || null
    );
  }, [activeCategory, categoryItems]);

  const visibleSubcategories = useMemo(() => {
    if (!activeCategoryObj || !Array.isArray(activeCategoryObj.subcategories)) {
      return [];
    }
    return activeCategoryObj.subcategories.filter(
      (sub) =>
        (subcategoryCounts[sub.name] || 0) > 0 ||
        (activeSubcategory &&
          activeSubcategory.trim().toLowerCase() === sub.name.trim().toLowerCase())
    );
  }, [activeCategoryObj, subcategoryCounts, activeSubcategory]);

  const nonEmptyCategories = (availableCategories || OFFICIAL_CATEGORIES).filter(
    (cat) => (categoryCounts[cat] || 0) > 0 || activeCategory === cat
  );

  const categories = [
    { id: null as string | null, label: 'Todo' },
    ...nonEmptyCategories.map((cat) => ({
      id: cat as string | null,
      label: cat,
    })),
  ];

  const activeKey = activeCategory || 'all';

  const updatePillGeometry = useCallback(() => {
    const activeBtn = buttonRefs.current[activeKey];
    if (!activeBtn) return;
    setPillStyle({
      left: activeBtn.offsetLeft,
      width: activeBtn.offsetWidth,
      ready: true,
    });
  }, [activeKey]);

  useLayoutEffect(() => {
    updatePillGeometry();
  }, [updatePillGeometry, categories.length]);

  useEffect(() => {
    const handleResize = () => updatePillGeometry();
    window.addEventListener('resize', handleResize);

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && trackRef.current) {
      observer = new ResizeObserver(() => updatePillGeometry());
      observer.observe(trackRef.current);
    }

    return () => {
      window.removeEventListener('resize', handleResize);
      if (observer) observer.disconnect();
    };
  }, [updatePillGeometry]);

  const centerButtonInScrollBar = (key: string) => {
    const btn = buttonRefs.current[key];
    const wrapper = scrollWrapperRef.current;
    if (btn && wrapper && wrapper.scrollWidth > wrapper.clientWidth) {
      const targetScrollLeft =
        btn.offsetLeft - wrapper.clientWidth / 2 + btn.offsetWidth / 2;
      wrapper.scrollTo({
        left: Math.max(0, targetScrollLeft),
        behavior: 'smooth',
      });
    }

    const gridEl = document.getElementById('grid-productos');
    if (gridEl) {
      const rect = gridEl.getBoundingClientRect();
      if (rect.top < 80) {
        gridEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }
  };

  const handleCategorySelect = (categoryId: string | null) => {
    onSelectCategory(categoryId);
    centerButtonInScrollBar(categoryId || 'all');
  };

  return (
    <div className="w-full space-y-2">
      <div ref={scrollWrapperRef} className="w-full overflow-x-auto no-scrollbar py-1 -my-1 px-0.5 -mx-0.5">
        <div
          ref={trackRef}
          className="relative flex items-center gap-1 sm:gap-1.5 p-1 bg-[#F7ECEF] rounded-2xl border border-[#DEC0CA]/45 w-max lg:w-auto isolate"
        >
          {/* Smooth gliding active capsule */}
          <span
            aria-hidden="true"
            style={{
              transform: `translate3d(${pillStyle.left}px, 0, 0)`,
              width: `${pillStyle.width}px`,
            }}
            className={`pointer-events-none absolute top-1 bottom-1 left-0 rounded-xl bg-[#FFFDFB] border border-[#DEC0CA]/65 shadow-sm will-change-[transform,width] ${
              pillStyle.ready
                ? 'transition-[transform,width,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] opacity-100'
                : 'opacity-0'
            }`}
          />

          {/* "Todo" & Dynamic Categories (clean, zero customer-facing counters) */}
          {categories.map((cat) => {
            const key = cat.id || 'all';
            const isActive = activeCategory === cat.id;
            return (
              <button
                key={key}
                ref={(el) => {
                  buttonRefs.current[key] = el;
                }}
                type="button"
                onClick={() => handleCategorySelect(cat.id)}
                className={`relative z-10 px-3.5 sm:px-4 py-2 min-h-[36px] text-xs rounded-xl whitespace-nowrap shrink-0 inline-flex items-center justify-center gap-1.5 cursor-pointer select-none font-semibold leading-none transition-colors duration-200 ${
                  isActive
                    ? `text-[#A84B68] ${!pillStyle.ready ? 'bg-[#FFFDFB] shadow-xs border border-[#DEC0CA]/65' : ''}`
                    : 'text-[#7A4E63] hover:text-[#592B40]'
                }`}
              >
                <span className="leading-none">{cat.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Subcategories Strip (shown cleanly only when an active category has subcategories) */}
      {activeCategory && onSelectSubcategory && visibleSubcategories.length > 0 && (
        <div className="w-full overflow-x-auto no-scrollbar py-1 -my-1 px-0.5 -mx-0.5">
          <div className="flex items-center gap-1.5 w-max py-0.5">
            <button
              type="button"
              onClick={() => onSelectSubcategory(null)}
              className={`inline-flex items-center justify-center px-3 py-1.5 rounded-full text-[11px] font-semibold leading-none border transition-colors cursor-pointer whitespace-nowrap ${
                !activeSubcategory
                  ? 'bg-[#A84B68] border-[#A84B68] text-white'
                  : 'bg-[#FFFDFB] border-[#DEC0CA]/55 text-[#7A4E63] hover:bg-[#F7ECEF] hover:border-[#A84B68] hover:text-[#592B40]'
              }`}
            >
              Todo en {activeCategory}
            </button>
            {visibleSubcategories.map((sub) => {
              const isSubActive =
                activeSubcategory?.trim().toLowerCase() === sub.name.trim().toLowerCase();
              return (
                <button
                  key={sub.id}
                  type="button"
                  onClick={() => onSelectSubcategory(isSubActive ? null : sub.name)}
                  className={`inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-medium leading-none border transition-colors cursor-pointer whitespace-nowrap ${
                    isSubActive
                      ? 'bg-[#F7ECEF] border-[#A84B68] text-[#592B40] font-semibold'
                      : 'bg-[#FFFDFB] border-[#DEC0CA]/55 text-[#7A4E63] hover:bg-[#F7ECEF] hover:border-[#A84B68] hover:text-[#592B40]'
                  }`}
                >
                  <span className="leading-none">{sub.name}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
