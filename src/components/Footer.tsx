import React from 'react';
import { MessageCircle, Heart, ShieldCheck, Truck, Instagram } from 'lucide-react';
import { StoreSettings, Brand, CategoryItem, OFFICIAL_CATEGORIES } from '../types/store';
import { createWhatsAppUrl, formatCOP } from '../utils/formatters';
import { getBrandSlug, getCategorySlug } from '../utils/seo';
import {
  BRAND_INSTITUTIONAL_DEFINITION,
  CLUB_DULZARA_URL,
  SEMANTIC_HUB_LIST,
  type SemanticHubSlug,
} from '../utils/seoAeoContent';
import {
  trackClubDulzaraClick,
  trackWhatsappAdviceClick,
} from '../utils/analyticsEvents';

interface FooterProps {
  settings: StoreSettings;
  onOpenAdmin: () => void;
  onFilterCategory: (category: string | null) => void;
  availableCategories?: string[];
  categories?: CategoryItem[];
  brands?: Brand[];
  onNavigateCatalog?: () => void;
  onNavigateCategories?: () => void;
  onNavigateBrands?: () => void;
  onSelectBrand?: (brand: Brand) => void;
  onNavigateHub?: (hubSlug: SemanticHubSlug, hashAnchor?: string) => void;
}

export const Footer: React.FC<FooterProps> = ({
  settings,
  onOpenAdmin,
  onFilterCategory,
  availableCategories,
  categories = [],
  brands = [],
  onNavigateCatalog,
  onNavigateCategories,
  onNavigateBrands,
  onSelectBrand,
  onNavigateHub,
}) => {
  const whatsappUrl = createWhatsAppUrl(
    settings.whatsappNumber,
    '¡Hola, Dulzara! Tengo una consulta sobre sus productos.'
  );

  const cleanInsta = settings.instagramHandle
    ? settings.instagramHandle.replace('@', '').trim()
    : 'dulzara_bq';
  const categoriesToDisplay =
    availableCategories && availableCategories.length > 0
      ? availableCategories
      : OFFICIAL_CATEGORIES;

  const handleLinkClick = (
    e: React.MouseEvent<HTMLAnchorElement>,
    callback: () => void
  ) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    callback();
  };

  return (
    <footer className="bg-[#FFFDFB] text-[#592B40] border-t border-[#DEC0CA]/65 pt-12 pb-24 sm:pb-20">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-12">
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-12 gap-8 lg:gap-12">
          {/* Brand info */}
          <div className="sm:col-span-2 md:col-span-5 space-y-4">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 sm:w-10 sm:h-10 flex items-center justify-center shrink-0">
                <img
                  src="/assets/aistudio/dulzara_destello_transparent.webp"
                  alt="Dulzara Destello"
                  width={40}
                  height={40}
                  loading="lazy"
                  decoding="async"
                  className="w-full h-full object-contain pointer-events-none"
                />
              </div>
              <span className="text-2xl font-serif-brand font-semibold text-[#592B40] tracking-wider block">
                DULZARA
              </span>
            </div>
            <p className="text-xs text-[#7A4E63] leading-relaxed max-w-sm">
              {BRAND_INSTITUTIONAL_DEFINITION}
            </p>
            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <a
                href={whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => trackWhatsappAdviceClick({ source_location: 'footer' })}
                className="inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-full bg-[#E8F3EC] border border-[#215B44]/25 text-[#215B44] hover:bg-[#215B44] hover:text-white text-xs font-semibold transition-colors"
              >
                <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                <span className="leading-none">Atención por WhatsApp</span>
              </a>
              <a
                href={`https://instagram.com/${cleanInsta}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-full bg-[#FBF5F7] border border-[#DEC0CA]/75 text-[#592B40] hover:bg-[#F7ECEF] hover:border-[#A84B68]/50 text-xs font-medium transition-colors"
              >
                <Instagram className="w-3.5 h-3.5 text-[#A84B68] shrink-0" />
                <span className="leading-none">@{cleanInsta}</span>
              </a>
            </div>
          </div>

          {/* Catalog Categories & Brands (Crawlable Internal Links) */}
          <div className="sm:col-span-1 md:col-span-3 space-y-3">
            <h4 className="text-xs uppercase tracking-wider font-semibold text-[#A84B68]">
              Tienda y Colecciones
            </h4>
            <ul className="space-y-2 text-xs text-[#7A4E63]">
              <li>
                <a
                  href="/catalogo"
                  onClick={(e) =>
                    handleLinkClick(e, () => {
                      if (onNavigateCatalog) onNavigateCatalog();
                      else onFilterCategory(null);
                    })
                  }
                  className="hover:text-[#A84B68] text-[#592B40] font-medium transition-colors inline-block"
                >
                  Catálogo completo
                </a>
              </li>
              <li>
                <a
                  href="/categorias"
                  onClick={(e) =>
                    handleLinkClick(e, () => {
                      if (onNavigateCategories) onNavigateCategories();
                    })
                  }
                  className="hover:text-[#A84B68] transition-colors inline-block"
                >
                  Todas las categorías
                </a>
              </li>
              {categoriesToDisplay.map((cat) => (
                <li key={cat}>
                  <a
                    href={`/categorias/${getCategorySlug(cat, categories)}`}
                    onClick={(e) => handleLinkClick(e, () => onFilterCategory(cat))}
                    className="hover:text-[#A84B68] transition-colors inline-block"
                  >
                    {cat}
                  </a>
                </li>
              ))}
              <li className="pt-1 border-t border-[#DEC0CA]/45">
                <a
                  href="/marcas"
                  onClick={(e) =>
                    handleLinkClick(e, () => {
                      if (onNavigateBrands) onNavigateBrands();
                    })
                  }
                  className="hover:text-[#A84B68] text-[#592B40] font-medium transition-colors inline-block"
                >
                  Marcas
                </a>
              </li>
              {brands.length > 0 && (
                <li className="flex flex-wrap gap-x-2.5 gap-y-1 pt-0.5 text-[11px] text-[#7A4E63]/85">
                  {brands.slice(0, 8).map((brand) => (
                    <a
                      key={brand.id}
                      href={`/marcas/${getBrandSlug(brand)}`}
                      onClick={(e) =>
                        handleLinkClick(e, () => {
                          if (onSelectBrand) onSelectBrand(brand);
                        })
                      }
                      className="hover:text-[#A84B68] transition-colors"
                    >
                      {brand.name}
                    </a>
                  ))}
                </li>
              )}
            </ul>
          </div>

          {/* Delivery & Trust */}
          <div className="sm:col-span-1 md:col-span-4 space-y-3">
            <h4 className="text-xs uppercase tracking-wider font-semibold text-[#A84B68]">
              Compromiso Dulzara
            </h4>
            <div className="space-y-2.5 text-xs text-[#7A4E63]">
              <div className="flex items-start gap-2">
                <Truck className="w-4 h-4 text-[#A84B68] shrink-0 mt-0.5" />
                <span>
                  Entregas rápidas y directas en Barranquilla y Soledad (sin demoras de transportadora). Domicilio gratis desde {formatCOP(settings.freeShippingThreshold)}. Próximamente en todo el Atlántico y Colombia.
                </span>
              </div>
              <div className="flex items-start gap-2">
                <ShieldCheck className="w-4 h-4 text-[#A84B68] shrink-0 mt-0.5" />
                <span>Productos 100% originales con empaque protegido de regalo.</span>
              </div>
              <div className="flex items-start gap-2">
                <Heart className="w-4 h-4 text-[#A84B68] shrink-0 mt-0.5" />
                <span>Atención directa y cercana para asesorarte con tus tonos ideales.</span>
              </div>
            </div>

            <div className="pt-3 border-t border-[#DEC0CA]/45 space-y-2">
              <h5 className="text-[11px] uppercase tracking-wider font-semibold text-[#A84B68]">
                Guías y Cobertura
              </h5>
              <ul className="space-y-1.5 text-xs text-[#7A4E63]">
                {SEMANTIC_HUB_LIST.map((hub) => (
                  <li key={hub.slug}>
                    <a
                      href={hub.path}
                      onClick={(e) =>
                        handleLinkClick(e, () => {
                          if (onNavigateHub) onNavigateHub(hub.slug);
                        })
                      }
                      className="hover:text-[#A84B68] transition-colors inline-block"
                    >
                      {hub.navLabel}
                    </a>
                  </li>
                ))}
                <li>
                  <a
                    href="/maquillaje-original-invima-colombia#politica-de-cambios"
                    onClick={(e) =>
                      handleLinkClick(e, () => {
                        if (onNavigateHub) {
                          onNavigateHub('maquillaje-original-invima-colombia', 'politica-de-cambios');
                        }
                      })
                    }
                    className="hover:text-[#A84B68] transition-colors inline-block"
                  >
                    Política de cambios y garantías
                  </a>
                </li>
                <li>
                  <a
                    href={CLUB_DULZARA_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => trackClubDulzaraClick({ source_location: 'footer' })}
                    className="hover:text-[#A84B68] font-medium text-[#592B40] transition-colors inline-block"
                  >
                    Club Dulzara (Dulzipuntos) ♡
                  </a>
                </li>
              </ul>
            </div>
          </div>
        </div>

        {/* Quiet Bottom Copyright & Discreet Admin Icon */}
        <div className="pt-8 border-t border-[#DEC0CA]/45 flex flex-col sm:flex-row items-center justify-between gap-4 text-[11px] text-[#7A4E63]">
          <p>© 2026 DULZARA. Todos los derechos reservados. Colombia.</p>
          <div className="flex items-center gap-3">
            <span>Precios en Pesos Colombianos</span>
            <button
              type="button"
              onClick={onOpenAdmin}
              aria-label="Acceso interno"
              title="Acceso interno"
              className="p-1.5 rounded-full text-[#7A4E63]/35 hover:text-[#A84B68] hover:bg-[#F7ECEF] transition-colors cursor-pointer"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </footer>
  );
};
