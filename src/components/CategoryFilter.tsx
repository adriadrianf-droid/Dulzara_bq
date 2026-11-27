import React, { useRef, useState, useLayoutEffect, useEffect, useCallback, useMemo } from 'react';
import { CategoryItem, OFFICIAL_CATEGORIES } from '../types/store';

interface CategoryFilterProps {
  activeCategory: string | null;
  onSelectCategory: (category: string | null) => void;
  totalProductsCount: number;
  categoryCounts: Record<string, number>;
  availableCategories?: string[];
  categoryItems?: CategoryItem[];
  activeSubcategory?: string | null;
  onSelectSubcategory?: (subcategory: string | null) => void;
  subcategoryCounts?: Record<string, number>;
  suppressActiveHighlight?: boolean;
}

export const CategoryFilter: React.FC<CategoryFilterProps> = ({
  activeCategory,
  onSelectCategory,
  totalProductsCount,
  categoryCounts,
  availableCategories,
  categoryItems,
  activeSubcategory = null,
  onSelectSubcategory,
  subcategoryCounts = {},
  suppressActiveHighlight = false,
}) => {
  const scrollWrapperRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const buttonRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const [pillStyle, setPillStyle] = useState<{
    left: number;
    width: number;
    ready: boolean;
  }>({ left: 0, width: 0, ready: false });

  const categoryImageMap = useMemo(() => {
    const map = new Map<string, string>();
    if (categoryItems) {
      for (const item of categoryItems) {
        if (item.imageUrl) {
          map.set(item.name.trim().toLowerCase(), item.imageUrl);
        }
      }
    }
    return map;
  }, [categoryItems]);

  const activeCategoryObj = useMemo(() => {
    if (!activeCategory || suppressActiveHighlight || !categoryItems) return null;
    return (
      categoryItems.find(
        (c) => c.name.trim().toLowerCase() === activeCategory.trim().toLowerCase()
      ) || null
    );
  }, [activeCategory, suppressActiveHighlight, categoryItems]);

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
    (cat) => (categoryCounts[cat] || 0) > 0 || (!suppressActiveHighlight && activeCategory === cat)
  );

  const categories = [
    { id: null as string | null, label: 'Todo', count: totalProductsCount, imageUrl: undefined },
    ...nonEmptyCategories.map((cat) => ({
      id: cat as string | null,
      label: cat,
      count: categoryCounts[cat] || 0,
      imageUrl: categoryImageMap.get(cat.trim().toLowerCase()),
    })),
  ];

  const activeKey = suppressActiveHighlight ? null : activeCategory || 'all';

  const updatePillGeometry = useCallback(() => {
    if (!activeKey) {
      setPillStyle((prev) => ({ ...prev, ready: false }));
      return;
    }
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
  }, [updatePillGeometry, categories.length, totalProductsCount]);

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
      <div ref={scrollWrapperRef} className="w-full overflow-x-auto no-scrollbar pb-0.5">
        <div
          ref={trackRef}
          className="relative flex items-center gap-1 sm:gap-1.5 p-1 bg-[#F7E5E9]/50 rounded-2xl border border-[#E8BFCB]/45 w-max lg:w-auto isolate"
        >
          {/* Smooth gliding active capsule */}
          <span
            aria-hidden="true"
            style={{
              transform: `translate3d(${pillStyle.left}px, 0, 0)`,
              width: `${pillStyle.width}px`,
            }}
            className={`pointer-events-none absolute top-1 bottom-1 left-0 rounded-xl bg-white border border-[#E8BFCB]/85 shadow-[0_2px_8px_-2px_rgba(185,120,139,0.22)] will-change-[transform,width] ${
              pillStyle.ready
                ? 'transition-[transform,width,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] opacity-100'
                : 'opacity-0'
            }`}
          />

          {/* "Todo" & Dynamic Categories (clean, zero customer-facing counters) */}
          {categories.map((cat) => {
            const key = cat.id || 'all';
            const isActive = !suppressActiveHighlight && activeCategory === cat.id;
            return (
              <button
                key={key}
                ref={(el) => {
                  buttonRefs.current[key] = el;
                }}
                type="button"
                onClick={() => handleCategorySelect(cat.id)}
                className={`relative z-10 px-3.5 sm:px-4 py-2 min-h-[36px] text-xs rounded-xl whitespace-nowrap shrink-0 flex items-center gap-1.5 cursor-pointer select-none font-semibold transition-colors duration-200 ${
                  isActive
                    ? `text-[#382A30] ${!pillStyle.ready ? 'bg-white shadow-xs border border-[#E8BFCB]' : ''}`
                    : 'text-[#382A30]/65 hover:text-[#382A30]'
                }`}
              >
                {cat.imageUrl && (
                  <img
                    src={cat.imageUrl}
                    alt=""
                    aria-hidden="true"
                    className="w-4 h-4 rounded-full object-cover border border-[#E8BFCB]/70 shrink-0"
                  />
                )}
                <span>{cat.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Subcategories Strip (shown cleanly only when an active category has subcategories) */}
      {!suppressActiveHighlight && activeCategory && onSelectSubcategory && visibleSubcategories.length > 0 && (
        <div className="w-full overflow-x-auto no-scrollbar">
          <div className="flex items-center gap-1.5 w-max py-0.5">
            <button
              type="button"
              onClick={() => onSelectSubcategory(null)}
              className={`px-3 py-1.5 rounded-full text-[11px] font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                !activeSubcategory
                  ? 'bg-[#382A30] border-[#382A30] text-white'
                  : 'bg-white border-[#E8BFCB]/65 text-[#5C4952] hover:border-[#B9788B]'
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
                  className={`px-3 py-1.5 rounded-full text-[11px] font-medium border transition-colors cursor-pointer whitespace-nowrap inline-flex items-center gap-1.5 ${
                    isSubActive
                      ? 'bg-[#FDF4F6] border-[#B9788B] text-[#382A30] font-semibold'
                      : 'bg-white border-[#E8BFCB]/65 text-[#5C4952] hover:border-[#B9788B]'
                  }`}
                >
                  {sub.imageUrl && (
                    <img
                      src={sub.imageUrl}
                      alt=""
                      aria-hidden="true"
                      className="w-4 h-4 rounded-full object-cover shrink-0"
                    />
                  )}
                  <span>{sub.name}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
