import React from 'react';
import { MessageCircle, Heart, ShieldCheck, Truck, Instagram } from 'lucide-react';
import { StoreSettings, Brand, CategoryItem, OFFICIAL_CATEGORIES } from '../types/store';
import { createWhatsAppUrl, formatCOP } from '../utils/formatters';
import { getBrandSlug, getCategorySlug } from '../utils/seo';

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
}) => {
  const whatsappUrl = createWhatsAppUrl(
    settings.whatsappNumber,
    '¡Hola equipo Dulzara! Tengo una consulta sobre sus productos.'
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
    <footer className="bg-[#382A30] text-[#FFFDF9] border-t border-[#382A30] pt-12 pb-24 sm:pb-20">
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
              <span className="text-2xl font-serif-brand font-semibold text-white tracking-wider block">
                DULZARA
              </span>
            </div>
            <p className="text-xs text-[#E8BFCB] leading-relaxed max-w-sm">
              Tienda multimarca colombiana dedicada a la belleza, maquillaje y cuidado personal. Fórmulas originales y pigmentos sofisticados para realzar tu delicadeza con total autenticidad.
            </p>
            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <a
                href={whatsappUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-full bg-[#25D366] text-white text-xs font-semibold hover:bg-[#20ba5a] transition-colors"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                <span>Atención por WhatsApp</span>
              </a>
              <a
                href={`https://instagram.com/${cleanInsta}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-full bg-[#E8BFCB]/20 border border-[#E8BFCB]/40 text-[#FFFDF9] hover:bg-[#E8BFCB]/30 text-xs font-medium transition-colors"
              >
                <Instagram className="w-3.5 h-3.5 text-[#E8BFCB]" />
                <span>@{cleanInsta}</span>
              </a>
            </div>
          </div>

          {/* Catalog Categories & Brands (Crawlable Internal Links) */}
          <div className="sm:col-span-1 md:col-span-3 space-y-3">
            <h4 className="text-xs uppercase tracking-wider font-semibold text-[#E8BFCB]">
              Tienda y Colecciones
            </h4>
            <ul className="space-y-2 text-xs text-white/80">
              <li>
                <a
                  href="/catalogo"
                  onClick={(e) =>
                    handleLinkClick(e, () => {
                      if (onNavigateCatalog) onNavigateCatalog();
                      else onFilterCategory(null);
                    })
                  }
                  className="hover:text-white text-[#E8BFCB] font-medium transition-colors inline-block"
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
                  className="hover:text-white transition-colors inline-block"
                >
                  Todas las categorías
                </a>
              </li>
              {categoriesToDisplay.map((cat) => (
                <li key={cat}>
                  <a
                    href={`/categorias/${getCategorySlug(cat, categories)}`}
                    onClick={(e) => handleLinkClick(e, () => onFilterCategory(cat))}
                    className="hover:text-white transition-colors inline-block"
                  >
                    {cat}
                  </a>
                </li>
              ))}
              <li className="pt-1 border-t border-white/10">
                <a
                  href="/marcas"
                  onClick={(e) =>
                    handleLinkClick(e, () => {
                      if (onNavigateBrands) onNavigateBrands();
                    })
                  }
                  className="hover:text-white text-[#E8BFCB] font-medium transition-colors inline-block"
                >
                  Marcas
                </a>
              </li>
              {brands.length > 0 && (
                <li className="flex flex-wrap gap-x-2.5 gap-y-1 pt-0.5 text-[11px] text-white/65">
                  {brands.slice(0, 8).map((brand) => (
                    <a
                      key={brand.id}
                      href={`/marcas/${getBrandSlug(brand)}`}
                      onClick={(e) =>
                        handleLinkClick(e, () => {
                          if (onSelectBrand) onSelectBrand(brand);
                        })
                      }
                      className="hover:text-white transition-colors"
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
            <h4 className="text-xs uppercase tracking-wider font-semibold text-[#E8BFCB]">
              Compromiso Dulzara
            </h4>
            <div className="space-y-2.5 text-xs text-white/80">
              <div className="flex items-start gap-2">
                <Truck className="w-4 h-4 text-[#E8BFCB] shrink-0 mt-0.5" />
                <span>
                  Entregas rápidas y directas en Barranquilla y Soledad (sin demoras de transportadora). Domicilio gratis desde {formatCOP(settings.freeShippingThreshold)}. Próximamente en todo el Atlántico y Colombia.
                </span>
              </div>
              <div className="flex items-start gap-2">
                <ShieldCheck className="w-4 h-4 text-[#E8BFCB] shrink-0 mt-0.5" />
                <span>Productos 100% originales con empaque protegido de regalo.</span>
              </div>
              <div className="flex items-start gap-2">
                <Heart className="w-4 h-4 text-[#E8BFCB] shrink-0 mt-0.5" />
                <span>Atención directa y cercana para asesorarte con tus tonos ideales.</span>
              </div>
            </div>
          </div>
        </div>

        {/* Quiet Bottom Copyright & Discreet Admin Icon */}
        <div className="pt-8 border-t border-white/10 flex flex-col sm:flex-row items-center justify-between gap-4 text-[11px] text-[#E8BFCB]">
          <p>© 2026 DULZARA. Todos los derechos reservados. Colombia.</p>
          <div className="flex items-center gap-3">
            <span>Precios en Pesos Colombianos</span>
            <button
              onClick={onOpenAdmin}
              aria-label="Acceso interno"
              title="Acceso interno"
              className="p-1.5 rounded-full text-white/25 hover:text-[#E8BFCB] hover:bg-white/5 transition-colors cursor-pointer"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </footer>
  );
};
