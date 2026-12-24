import React, { useMemo, useState } from 'react';
import { ArrowRight, ChevronRight, Sparkles, Layers, ChevronDown } from 'lucide-react';
import { CategoryItem, OFFICIAL_CATEGORIES, Product } from '../types/store';
import { getCategorySlug, getSubcategorySlug } from '../utils/seo';

interface CategoriesViewProps {
  categories: CategoryItem[];
  customerProducts: Product[];
  onNavigateHome: () => void;
  onNavigateCatalog: () => void;
  onSelectCategory: (category: string, subcategory?: string | null) => void;
}

const INITIAL_VISIBLE_SUBCATEGORIES = 4;

function getAdaptiveCategoryGridClass(count: number): string {
  if (count <= 1) return 'grid-cols-1 max-w-md mx-auto';
  if (count === 2) return 'grid-cols-1 sm:grid-cols-2 max-w-3xl mx-auto';
  if (count === 3) return 'grid-cols-1 sm:grid-cols-3';
  if (count === 4) return 'grid-cols-2 sm:grid-cols-2 lg:grid-cols-4';
  if (count <= 6) return 'grid-cols-2 sm:grid-cols-3';
  return 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-4';
}

export const CategoriesView: React.FC<CategoriesViewProps> = ({
  categories,
  customerProducts,
  onNavigateHome,
  onNavigateCatalog,
  onSelectCategory,
}) => {
  const [expandedCategorySlugs, setExpandedCategorySlugs] = useState<Record<string, boolean>>({});
  const [failedCategoryImages, setFailedCategoryImages] = useState<Record<string, boolean>>({});

  const activeCategoryCards = useMemo(() => {
    const orderedNames =
      categories.length > 0 ? categories.map((c) => c.name) : [...OFFICIAL_CATEGORIES];

    const allNames = [...orderedNames];
    for (const p of customerProducts) {
      if (p.category && !allNames.some((n) => n.toLowerCase() === p.category.toLowerCase())) {
        allNames.push(p.category);
      }
    }

    return allNames
      .map((name) => {
        const catObj = categories.find(
          (c) => c.name.toLowerCase() === name.toLowerCase()
        );
        const catProducts = customerProducts.filter(
          (p) => p.category.toLowerCase() === name.toLowerCase()
        );
        if (catProducts.length === 0) return null;

        const slug = getCategorySlug(name, categories);
        // Strictly use the real admin-configured category cover photo; show Dulzara placeholder if unset
        const coverImage = catObj?.imageUrl?.trim() || '';

        const activeSubcategories = (catObj?.subcategories || [])
          .map((sub) => {
            const hasProducts = catProducts.some(
              (p) => (p.subcategory || '').toLowerCase() === sub.name.toLowerCase()
            );
            if (!hasProducts) return null;
            return {
              id: sub.id,
              name: sub.name,
              slug: getSubcategorySlug(sub.name, name, categories),
            };
          })
          .filter(Boolean) as Array<{
          id: string;
          name: string;
          slug: string;
        }>;

        return {
          name,
          slug,
          imageUrl: coverImage,
          subcategories: activeSubcategories,
        };
      })
      .filter(Boolean) as Array<{
      name: string;
      slug: string;
      imageUrl: string;
      subcategories: Array<{
        id: string;
        name: string;
        slug: string;
      }>;
    }>;
  }, [categories, customerProducts]);

  const handleLinkClick = (
    e: React.MouseEvent<HTMLAnchorElement>,
    callback: () => void
  ) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    callback();
  };

  const toggleExpandSubcategories = (e: React.MouseEvent, slug: string) => {
    e.stopPropagation();
    setExpandedCategorySlugs((prev) => ({ ...prev, [slug]: !prev[slug] }));
  };

  const gridClass = getAdaptiveCategoryGridClass(activeCategoryCards.length);

  return (
    <section className="py-6 sm:py-9 lg:py-11 max-w-7xl mx-auto px-3.5 sm:px-6 lg:px-8 space-y-6 sm:space-y-8">
      {/* Breadcrumbs */}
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
        <span className="text-[#592B40] font-medium" aria-current="page">
          Categorías
        </span>
      </nav>

      {/* Editorial Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 border-b border-[#DEC0CA]/45 pb-5">
        <div className="space-y-1">
          <span className="inline-flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#A84B68]">
            <span aria-hidden="true" className="w-4 h-[1.5px] bg-[#A84B68]/55 rounded-full" />
            <span>Explorar por Sección</span>
            <span aria-hidden="true" className="text-[10px] font-serif">✦</span>
          </span>
          <h1 className="text-2xl sm:text-3xl font-serif-brand font-semibold text-[#592B40] leading-tight text-balance">
            Categorías de Belleza
          </h1>
        </div>

        <a
          href="/catalogo"
          onClick={(e) => handleLinkClick(e, onNavigateCatalog)}
          className="group inline-flex items-center gap-1.5 text-xs sm:text-[13px] font-semibold text-[#A84B68] hover:text-[#8F3B56] transition-colors shrink-0 self-start sm:self-auto"
        >
          <span>Ver todo el catálogo</span>
          <ArrowRight className="w-3.5 h-3.5 text-[#A84B68] group-hover:translate-x-0.5 transition-transform" />
        </a>
      </div>

      {/* Editorial Full-Bleed Category Cards */}
      {activeCategoryCards.length === 0 ? (
        <div className="py-12 text-center bg-[#FFFDFB] rounded-3xl border border-[#DEC0CA]/55 space-y-3">
          <div className="w-12 h-12 rounded-full bg-[#F7ECEF] flex items-center justify-center mx-auto text-[#A84B68]">
            <Sparkles className="w-5 h-5" />
          </div>
          <h2 className="text-lg font-serif-brand font-semibold text-[#592B40]">
            Estamos organizando nuestras categorías
          </h2>
          <p className="text-xs text-[#7A4E63] max-w-sm mx-auto">
            Pronto podrás explorar todas las secciones activas de Dulzara.
          </p>
        </div>
      ) : (
        <div className={`grid ${gridClass} gap-3.5 sm:gap-5 lg:gap-6`}>
          {activeCategoryCards.map((cat) => {
            const hasSubcategories = cat.subcategories.length > 0;
            const hasOverflowSubcategories =
              cat.subcategories.length > INITIAL_VISIBLE_SUBCATEGORIES;
            const isExpanded = Boolean(expandedCategorySlugs[cat.slug]);
            const shownSubcategories = isExpanded
              ? cat.subcategories
              : cat.subcategories.slice(0, INITIAL_VISIBLE_SUBCATEGORIES);
            const hiddenCount = cat.subcategories.length - INITIAL_VISIBLE_SUBCATEGORIES;

            return (
              <article
                key={cat.slug}
                onClick={() => onSelectCategory(cat.name, null)}
                className="group relative bg-[#FFFDFB] rounded-2xl sm:rounded-3xl border border-[#DEC0CA]/55 hover:border-[#A84B68]/80 transition-all duration-300 shadow-[0_4px_18px_-10px_rgba(89,43,64,0.10)] hover:shadow-[0_14px_30px_-14px_rgba(168,75,104,0.24)] hover:-translate-y-0.5 overflow-hidden flex flex-col h-full cursor-pointer"
              >
                {/* Full-Bleed Editorial Cover Image */}
                <a
                  href={`/categorias/${cat.slug}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    handleLinkClick(e, () => onSelectCategory(cat.name, null));
                  }}
                  className="relative aspect-[4/3] w-full bg-[#FBF5F7] overflow-hidden block shrink-0"
                >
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
                      className="w-full h-full object-cover object-center group-hover:scale-[1.04] transition-transform duration-500 ease-out"
                    />
                  ) : (
                    <div className="w-full h-full bg-gradient-to-br from-[#FBF5F7] to-[#F7ECEF] flex items-center justify-center text-[#A84B68]/55">
                      <Layers className="w-9 h-9" strokeWidth={1.5} />
                    </div>
                  )}
                </a>

                {/* Refined Editorial Footer: Category Name + Arrow + Optional Subcategories */}
                <div className="px-3.5 py-3.5 sm:px-5 sm:py-4 flex-1 flex flex-col justify-between gap-2.5 bg-[#FFFDFB]">
                  <a
                    href={`/categorias/${cat.slug}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleLinkClick(e, () => onSelectCategory(cat.name, null));
                    }}
                    className="flex items-center justify-between gap-2.5 group/title"
                  >
                    <h2 className="text-[16px] sm:text-lg font-serif-brand font-semibold text-[#592B40] group-hover:text-[#A84B68] transition-colors leading-snug">
                      {cat.name}
                    </h2>
                    <span className="w-7 h-7 rounded-full bg-[#F7ECEF] border border-[#DEC0CA]/55 group-hover:bg-[#A84B68] group-hover:border-[#A84B68] text-[#A84B68] group-hover:text-white flex items-center justify-center shrink-0 transition-all duration-200">
                      <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
                    </span>
                  </a>

                  {hasSubcategories && (
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="flex flex-wrap items-center gap-1.5 pt-2.5 border-t border-[#DEC0CA]/35"
                    >
                      {shownSubcategories.map((sub) => (
                        <a
                          key={sub.id}
                          href={`/categorias/${cat.slug}/${sub.slug}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleLinkClick(e, () => onSelectCategory(cat.name, sub.name));
                          }}
                          className="px-2.5 py-1 rounded-full bg-[#F7ECEF] hover:bg-[#E6C1CC]/45 border border-[#DEC0CA]/45 hover:border-[#A84B68]/70 text-[11px] font-medium text-[#592B40] transition-colors leading-none"
                        >
                          {sub.name}
                        </a>
                      ))}

                      {hasOverflowSubcategories && (
                        <button
                          type="button"
                          onClick={(e) => toggleExpandSubcategories(e, cat.slug)}
                          aria-expanded={isExpanded}
                          className="inline-flex items-center gap-0.5 px-2 py-1 rounded-full text-[11px] font-semibold text-[#A84B68] hover:text-[#8F3B56] hover:bg-[#F7ECEF] transition-colors cursor-pointer leading-none"
                        >
                          <span>{isExpanded ? 'Menos' : `+${hiddenCount}`}</span>
                          <ChevronDown
                            className={`w-3 h-3 transition-transform duration-200 ${
                              isExpanded ? 'rotate-180' : ''
                            }`}
                          />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
};
