import React, { useState, useMemo, useEffect } from 'react';
import {
  Plus,
  Search,
  Edit2,
  Trash2,
  Upload,
  Loader2,
  Image as ImageIcon,
  Layers,
  Link2,
  Unlink,
  Check,
  X,
  ExternalLink,
  Copy,
  CheckSquare,
  Square,
  Sparkles,
  Tag,
} from 'lucide-react';
import { Brand, Product, CategoryItem, OFFICIAL_CATEGORIES } from '../types/store';
import { storeService } from '../services/storeService';
import { formatCOP, matchesSearchQuery } from '../utils/formatters';
import { toSlug, getBrandSlug, CANONICAL_ORIGIN } from '../utils/seo';
import { isCatalogProductAvailable } from '../utils/availability';
import { finalizeAdminImage } from '../utils/imageStorage';
import { BeautyImage } from './BeautyImage';

interface AdminBrandsTabProps {
  brands: Brand[];
  products: Product[];
  categories?: CategoryItem[];
  onRefreshData: () => void;
  onShowFeedback: (message: string) => void;
  externalCreateTrigger?: number;
}

/**
 * Optimizes a brand logo uploaded from the admin's device while preserving PNG/WebP transparency.
 */
function compressBrandLogo(
  file: File,
  maxDim = 560,
  maxDataUrlLength = 140000
): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('Por favor selecciona un archivo de imagen válido (PNG, WebP, JPG o SVG).'));
      return;
    }

    const reader = new FileReader();
    reader.onload = (event) => {
      const dataUrl = event.target?.result as string;
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        let width = img.naturalWidth || img.width || maxDim;
        let height = img.naturalHeight || img.height || maxDim;

        if (width > maxDim || height > maxDim) {
          if (width > height) {
            height = Math.max(1, Math.round((height * maxDim) / width));
            width = maxDim;
          } else {
            width = Math.max(1, Math.round((width * maxDim) / height));
            height = maxDim;
          }
        }

        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('No se pudo procesar el logotipo en este navegador.'));
          return;
        }
        ctx.clearRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);

        const tryEncode = (q: number): string => {
          let encoded = '';
          try {
            encoded = canvas.toDataURL('image/webp', q);
          } catch {
            encoded = '';
          }
          if (!encoded || !encoded.startsWith('data:image/webp')) {
            encoded = canvas.toDataURL('image/png');
          }
          return encoded;
        };

        let result = tryEncode(0.88);
        if (result.length > maxDataUrlLength) {
          result = tryEncode(0.72);
        }
        if (result.length > maxDataUrlLength) {
          const scale = Math.sqrt(maxDataUrlLength / result.length) * 0.9;
          canvas.width = Math.max(120, Math.round(width * scale));
          canvas.height = Math.max(120, Math.round(height * scale));
          const ctx2 = canvas.getContext('2d');
          if (ctx2) {
            ctx2.clearRect(0, 0, canvas.width, canvas.height);
            ctx2.drawImage(img, 0, 0, canvas.width, canvas.height);
            result = tryEncode(0.72);
          }
        }

        resolve(result);
      };
      img.onerror = () => reject(new Error('No se pudo leer la imagen del logotipo.'));
      img.src = dataUrl;
    };
    reader.onerror = () => reject(new Error('No se pudo cargar el archivo desde tu dispositivo.'));
    reader.readAsDataURL(file);
  });
}

export const AdminBrandsTab: React.FC<AdminBrandsTabProps> = ({
  brands,
  products,
  categories = [],
  onRefreshData,
  onShowFeedback,
  externalCreateTrigger = 0,
}) => {
  const [brandSearchQuery, setBrandSearchQuery] = useState('');
  const [copiedBrandId, setCopiedBrandId] = useState<string | null>(null);

  // Create / Edit Brand Modal state
  const [isBrandModalOpen, setIsBrandModalOpen] = useState(false);
  const [editingBrand, setEditingBrand] = useState<Brand | null>(null);
  const [brandFormName, setBrandFormName] = useState('');
  const [brandFormLogo, setBrandFormLogo] = useState('');
  const [brandFormDesc, setBrandFormDesc] = useState('');
  const [isCompressingLogo, setIsCompressingLogo] = useState(false);
  const [isSavingBrand, setIsSavingBrand] = useState(false);
  const [brandFormError, setBrandFormError] = useState<string | null>(null);

  // Delete Brand confirmation modal state
  const [brandToDelete, setBrandToDelete] = useState<{
    brand: Brand;
    linkedCount: number;
  } | null>(null);
  const [isDeletingBrand, setIsDeletingBrand] = useState(false);

  // Product Association Manager Modal state
  const [managingBrandId, setManagingBrandId] = useState<string | null>(null);
  const [managerTab, setManagerTab] = useState<'associated' | 'catalog'>('associated');
  const [managerSearch, setManagerSearch] = useState('');
  const [managerCategoryFilter, setManagerCategoryFilter] = useState<string>('todos');
  const [onlyUnassignedCatalog, setOnlyUnassignedCatalog] = useState(false);
  const [selectedAssociatedIds, setSelectedAssociatedIds] = useState<Set<string>>(new Set());
  const [selectedCatalogIds, setSelectedCatalogIds] = useState<Set<string>>(new Set());
  const [isUpdatingAssociations, setIsUpdatingAssociations] = useState(false);
  const [managerError, setManagerError] = useState<string | null>(null);

  const managingBrand = useMemo(
    () => (managingBrandId ? brands.find((b) => b.id === managingBrandId) || null : null),
    [brands, managingBrandId]
  );

  // Brand lookup map for badges
  const brandById = useMemo(() => {
    const map = new Map<string, Brand>();
    for (const b of brands) {
      map.set(b.id, b);
    }
    return map;
  }, [brands]);

  // Precompute reference stats per brand
  const brandProductStats = useMemo(() => {
    const stats = new Map<string, { total: number; inStock: number; products: Product[] }>();
    for (const b of brands) {
      stats.set(b.id, { total: 0, inStock: 0, products: [] });
    }
    for (const p of products) {
      if (p.isRecognizedBrand && p.brandId && stats.has(p.brandId)) {
        const entry = stats.get(p.brandId)!;
        entry.total += 1;
        if (isCatalogProductAvailable(p)) entry.inStock += 1;
        entry.products.push(p);
      }
    }
    return stats;
  }, [brands, products]);

  // Open Create modal when triggered by header "+ Nueva Marca" button
  useEffect(() => {
    if (externalCreateTrigger > 0) {
      handleOpenCreateBrand();
    }
  }, [externalCreateTrigger]);

  useEffect(() => {
    const hasOpenModal =
      Boolean(brandToDelete) || Boolean(managingBrandId) || isBrandModalOpen;
    if (!hasOpenModal) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (brandToDelete && !isDeletingBrand) {
        setBrandToDelete(null);
      } else if (managingBrandId && !isUpdatingAssociations) {
        setManagingBrandId(null);
      } else if (isBrandModalOpen && !isSavingBrand) {
        setIsBrandModalOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    brandToDelete,
    isDeletingBrand,
    managingBrandId,
    isUpdatingAssociations,
    isBrandModalOpen,
    isSavingBrand,
  ]);

  // Filtered brands list (matches brand name, description, or any associated product name)
  const filteredBrands = useMemo(() => {
    const q = brandSearchQuery.trim();
    if (!q) return brands;
    return brands.filter((b) => {
      if (
        matchesSearchQuery(b.name, q) ||
        matchesSearchQuery(b.description || '', q) ||
        matchesSearchQuery(b.slug, q)
      ) {
        return true;
      }
      const associated = brandProductStats.get(b.id)?.products || [];
      return associated.some((p) => matchesSearchQuery(p.name, q));
    });
  }, [brands, brandSearchQuery, brandProductStats]);

  // Products associated with managingBrand
  const associatedProducts = useMemo(() => {
    if (!managingBrand) return [];
    const list = products.filter(
      (p) => p.isRecognizedBrand && p.brandId === managingBrand.id
    );
    const q = managerSearch.trim();
    if (!q) return list;
    return list.filter(
      (p) =>
        matchesSearchQuery(p.name, q) ||
        matchesSearchQuery(p.category || '', q) ||
        matchesSearchQuery(p.shortDescription || '', q)
    );
  }, [managingBrand, products, managerSearch]);

  // Catalog products available to associate with managingBrand
  const availableCatalogProducts = useMemo(() => {
    if (!managingBrand) return [];
    const q = managerSearch.trim();
    return products.filter((p) => {
      // Exclude products already linked to this brand
      if (p.isRecognizedBrand && p.brandId === managingBrand.id) return false;
      if (onlyUnassignedCatalog && p.isRecognizedBrand && p.brandId) return false;
      if (managerCategoryFilter !== 'todos' && p.category !== managerCategoryFilter) return false;
      if (q) {
        return (
          matchesSearchQuery(p.name, q) ||
          matchesSearchQuery(p.category || '', q) ||
          matchesSearchQuery(p.shortDescription || '', q)
        );
      }
      return true;
    });
  }, [managingBrand, products, managerSearch, managerCategoryFilter, onlyUnassignedCatalog]);

  const handleOpenCreateBrand = () => {
    setEditingBrand(null);
    setBrandFormName('');
    setBrandFormLogo('');
    setBrandFormDesc('');
    setBrandFormError(null);
    setIsBrandModalOpen(true);
  };

  const handleOpenEditBrand = (brand: Brand) => {
    setEditingBrand(brand);
    setBrandFormName(brand.name);
    setBrandFormLogo(brand.logoUrl);
    setBrandFormDesc(brand.description || '');
    setBrandFormError(null);
    setIsBrandModalOpen(true);
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setBrandFormError(null);
    setIsCompressingLogo(true);
    try {
      const optimized = await compressBrandLogo(file);
      const { url } = await finalizeAdminImage(optimized, 'dulzara/brands');
      setBrandFormLogo(url);
    } catch (err) {
      setBrandFormError(
        err instanceof Error ? err.message : 'No se pudo procesar el logotipo seleccionado.'
      );
    } finally {
      setIsCompressingLogo(false);
    }
  };

  const handleSaveBrand = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingBrand) return;
    setBrandFormError(null);

    if (!brandFormName.trim()) {
      setBrandFormError('Escribe el nombre de la marca.');
      return;
    }
    if (!brandFormLogo.trim()) {
      setBrandFormError('Carga la imagen del logotipo de la marca desde tu dispositivo.');
      return;
    }

    setIsSavingBrand(true);
    try {
      if (editingBrand) {
        const updated = await storeService.updateBrand(editingBrand.id, {
          name: brandFormName.trim(),
          logoUrl: brandFormLogo,
          description: brandFormDesc.trim(),
        });
        onShowFeedback(`Marca "${updated.name}" actualizada correctamente.`);
      } else {
        const created = await storeService.addBrand({
          name: brandFormName.trim(),
          logoUrl: brandFormLogo,
          description: brandFormDesc.trim(),
        });
        onShowFeedback(`Marca "${created.name}" creada y disponible en /marcas/${created.slug}.`);
      }
      setIsBrandModalOpen(false);
      onRefreshData();
    } catch (err) {
      setBrandFormError(
        err instanceof Error ? err.message : 'No se pudo guardar la marca en la base de datos.'
      );
    } finally {
      setIsSavingBrand(false);
    }
  };

  const handleConfirmDeleteBrand = async () => {
    if (!brandToDelete || isDeletingBrand) return;
    setIsDeletingBrand(true);
    try {
      const { brand } = brandToDelete;
      const result = await storeService.deleteBrand(brand.id);
      if (managingBrandId === brand.id) {
        setManagingBrandId(null);
      }
      onRefreshData();
      const unlinkNote =
        result.unlinkedCount > 0
          ? ` Se desvincularon ${result.unlinkedCount} ${
              result.unlinkedCount === 1 ? 'producto' : 'productos'
            } (siguen intactos en el catálogo general).`
          : '';
      onShowFeedback(`Marca "${brand.name}" eliminada.${unlinkNote}`);
      setBrandToDelete(null);
    } catch (err) {
      onShowFeedback(
        err instanceof Error ? err.message : 'Ocurrió un error al eliminar la marca.'
      );
    } finally {
      setIsDeletingBrand(false);
    }
  };

  const handleOpenProductManager = (brand: Brand, initialSubTab: 'associated' | 'catalog' = 'associated') => {
    setManagingBrandId(brand.id);
    setManagerTab(initialSubTab);
    setManagerSearch('');
    setManagerCategoryFilter('todos');
    setOnlyUnassignedCatalog(false);
    setSelectedAssociatedIds(new Set());
    setSelectedCatalogIds(new Set());
    setManagerError(null);
  };

  const toggleSelection = (
    id: string,
    setter: React.Dispatch<React.SetStateAction<Set<string>>>
  ) => {
    setter((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const handleAssignSelected = async () => {
    if (!managingBrand || selectedCatalogIds.size === 0) return;
    setManagerError(null);
    setIsUpdatingAssociations(true);
    try {
      const count = await storeService.assignProductsToBrand(
        managingBrand.id,
        Array.from(selectedCatalogIds)
      );
      setSelectedCatalogIds(new Set());
      onRefreshData();
      onShowFeedback(
        `Se ${count === 1 ? 'asoció 1 producto' : `asociaron ${count} productos`} a "${managingBrand.name}".`
      );
    } catch (err) {
      setManagerError(
        err instanceof Error ? err.message : 'No se pudieron asociar los productos seleccionados.'
      );
    } finally {
      setIsUpdatingAssociations(false);
    }
  };

  const handleUnlinkProducts = async (ids: string[]) => {
    if (!managingBrand || ids.length === 0) return;
    setManagerError(null);
    setIsUpdatingAssociations(true);
    try {
      const count = await storeService.unlinkProductsFromBrand(ids, managingBrand.id);
      setSelectedAssociatedIds((prev) => {
        const next = new Set(prev);
        for (const id of ids) next.delete(id);
        return next;
      });
      onRefreshData();
      onShowFeedback(
        `Se ${count === 1 ? 'desvinculó 1 producto' : `desvincularon ${count} productos`} de "${managingBrand.name}" (permanecen en el catálogo general).`
      );
    } catch (err) {
      setManagerError(
        err instanceof Error ? err.message : 'No se pudieron desvincular los productos.'
      );
    } finally {
      setIsUpdatingAssociations(false);
    }
  };

  const handleCopyBrandLink = async (brand: Brand) => {
    const slug = getBrandSlug(brand);
    const url =
      typeof window !== 'undefined' && window.location.origin
        ? `${window.location.origin}/marcas/${slug}`
        : `${CANONICAL_ORIGIN}/marcas/${slug}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedBrandId(brand.id);
      setTimeout(() => {
        setCopiedBrandId((curr) => (curr === brand.id ? null : curr));
      }, 2000);
    } catch {
      onShowFeedback(`Enlace de marca: /marcas/${slug}`);
    }
  };

  const totalAssignedProducts = useMemo(
    () =>
      products.filter(
        (p) => p.isRecognizedBrand && p.brandId && brandById.has(p.brandId)
      ).length,
    [products, brandById]
  );

  const previewSlug = toSlug(brandFormName) || 'nombre-de-la-marca';

  return (
    <div className="space-y-5">
      {/* Top Search & Summary Bar */}
      <div className="flex flex-col sm:flex-row gap-3 justify-between items-stretch sm:items-center bg-[#FFFDFB] p-4 rounded-2xl border border-[#DEC0CA]/55 shadow-2xs">
        <div className="relative w-full sm:w-80">
          <Search className="w-4 h-4 text-[#A84B68] absolute left-3 top-2.5" />
          <input
            type="text"
            placeholder="Buscar marca o producto asociado..."
            value={brandSearchQuery}
            onChange={(e) => setBrandSearchQuery(e.target.value)}
            className="w-full pl-9 pr-3 py-1.5 text-xs rounded-xl bg-[#FFFDFB] border border-[#DEC0CA]/60 focus:border-[#A84B68] text-[#592B40] placeholder-[#7A4E63]/65 focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between sm:justify-end gap-3 text-xs">
          <div className="flex items-center gap-3 text-[#7A4E63]">
            <span>
              <strong className="text-[#592B40] tabular-nums">{brands.length}</strong>{' '}
              {brands.length === 1 ? 'marca' : 'marcas'}
            </span>
            <span className="text-[#DEC0CA]">|</span>
            <span>
              <strong className="text-[#A84B68] tabular-nums">{totalAssignedProducts}</strong>{' '}
              {totalAssignedProducts === 1 ? 'referencia asociada' : 'referencias asociadas'}
            </span>
          </div>

          <button
            type="button"
            onClick={handleOpenCreateBrand}
            className="btn-dulzara-primary px-4 py-2 text-xs font-semibold rounded-xl transition-all flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Nueva Marca</span>
          </button>
        </div>
      </div>

      {/* Brands Grid or Empty State */}
      {brands.length === 0 ? (
        <div className="bg-[#FFFDFB] rounded-3xl border border-[#DEC0CA]/55 p-10 sm:p-14 text-center space-y-4 shadow-xs">
          <div className="w-16 h-16 rounded-full bg-[#F7ECEF] border border-[#DEC0CA]/55 flex items-center justify-center mx-auto text-[#A84B68]">
            <Tag className="w-7 h-7" />
          </div>
          <div className="max-w-md mx-auto space-y-1.5">
            <h3 className="text-lg font-serif-brand font-semibold text-[#592B40]">
              Aún no hay marcas registradas
            </h3>
            <p className="text-xs text-[#7A4E63] leading-relaxed">
              Agrega las marcas oficiales de tu catálogo con su nombre y logotipo. Podrás asociar múltiples productos existentes sin duplicar inventario ni precios.
            </p>
          </div>
          <button
            type="button"
            onClick={handleOpenCreateBrand}
            className="btn-dulzara-primary inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold rounded-full transition-all cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Agregar primera marca</span>
          </button>
        </div>
      ) : filteredBrands.length === 0 ? (
        <div className="bg-[#FFFDFB] rounded-2xl border border-[#DEC0CA]/55 p-10 text-center text-xs text-[#7A4E63] space-y-2">
          <p>No encontramos marcas ni productos asociados que coincidan con "{brandSearchQuery}".</p>
          <button
            type="button"
            onClick={() => setBrandSearchQuery('')}
            className="text-[#A84B68] font-semibold hover:underline cursor-pointer"
          >
            Ver todas las marcas
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredBrands.map((brand) => {
            const stats = brandProductStats.get(brand.id) || {
              total: 0,
              inStock: 0,
              products: [],
            };
            const brandSlug = getBrandSlug(brand);
            return (
              <div
                key={brand.id}
                className="bg-[#FFFDFB] rounded-2xl border border-[#DEC0CA]/55 shadow-2xs hover:shadow-md hover:border-[#A84B68]/65 transition-all flex flex-col overflow-hidden"
              >
                {/* Logo Showcase + Brand Identity */}
                <div className="p-4 sm:p-5 flex items-center gap-4 border-b border-[#DEC0CA]/35">
                  <div className="w-20 h-20 rounded-2xl bg-[#FBF5F7] border border-[#DEC0CA]/45 flex items-center justify-center p-2.5 shrink-0 overflow-hidden">
                    <img
                      src={brand.logoUrl}
                      alt={`Logo de ${brand.name}`}
                      className="max-w-full max-h-full object-contain"
                    />
                  </div>
                  <div className="min-w-0 flex-1 space-y-1">
                    <h4 className="text-base font-serif-brand font-semibold text-[#592B40] truncate">
                      {brand.name}
                    </h4>
                    <div className="flex items-center gap-1.5 text-[11px] text-[#7A4E63]">
                      <span className="font-mono truncate">/marcas/{brandSlug}</span>
                      <button
                        type="button"
                        onClick={() => handleCopyBrandLink(brand)}
                        title="Copiar enlace público de esta marca"
                        className="p-1 rounded-md text-[#A84B68] hover:bg-[#F7ECEF] transition-colors shrink-0 cursor-pointer"
                      >
                        {copiedBrandId === brand.id ? (
                          <Check className="w-3 h-3 text-[#215B44]" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                      </button>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] pt-0.5">
                      <span className="font-semibold text-[#A84B68] tabular-nums">
                        {stats.total} {stats.total === 1 ? 'referencia' : 'referencias'}
                      </span>
                      <span className="text-[#DEC0CA]">·</span>
                      <span className="text-[#7A4E63] tabular-nums">
                        {stats.inStock} disponibles
                      </span>
                    </div>
                  </div>
                </div>

                {/* Associated products quick preview */}
                <div className="px-4 sm:px-5 py-3 bg-[#FBF5F7]/70 flex-1 space-y-2">
                  {brand.description && (
                    <p className="text-[11px] text-[#7A4E63] line-clamp-2 leading-relaxed">
                      {brand.description}
                    </p>
                  )}

                  {stats.products.length > 0 ? (
                    <div className="space-y-1.5">
                      <span className="text-[10px] uppercase tracking-wider font-semibold text-[#7A4E63] block">
                        Productos vinculados:
                      </span>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {stats.products.slice(0, 4).map((prod) => (
                          <div
                            key={prod.id}
                            title={`${prod.name} (${formatCOP(prod.price)})`}
                            className="flex items-center gap-1.5 pr-2 py-0.5 pl-0.5 rounded-lg bg-[#FFFDFB] border border-[#DEC0CA]/45 max-w-[155px]"
                          >
                            <div className="w-5 h-5 rounded-md overflow-hidden bg-[#F7ECEF]/60 shrink-0">
                              <BeautyImage
                                src={prod.imageUrl}
                                alt={prod.name}
                                category={prod.category}
                                className="w-full h-full object-cover"
                              />
                            </div>
                            <span className="text-[10.5px] text-[#592B40] truncate">
                              {prod.name}
                            </span>
                          </div>
                        ))}
                        {stats.products.length > 4 && (
                          <span className="text-[10.5px] font-semibold text-[#A84B68] pl-1">
                            +{stats.products.length - 4} más
                          </span>
                        )}
                      </div>
                    </div>
                  ) : (
                    <p className="text-[11px] text-[#7A4E63] italic">
                      Sin productos asociados aún. Usa «Gestionar productos» para vincular referencias del catálogo.
                    </p>
                  )}
                </div>

                {/* Action Footer */}
                <div className="px-4 py-3 bg-[#FFFDFB] border-t border-[#DEC0CA]/35 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      handleOpenProductManager(
                        brand,
                        stats.total > 0 ? 'associated' : 'catalog'
                      )
                    }
                    className="btn-dulzara-secondary flex-1 py-2 px-3 rounded-xl text-xs font-semibold transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Layers className="w-3.5 h-3.5 text-[#A84B68]" />
                    <span>Gestionar productos</span>
                  </button>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleOpenEditBrand(brand)}
                      className="p-2 text-[#7A4E63] hover:text-[#A84B68] hover:bg-[#F7ECEF] rounded-xl transition-colors cursor-pointer"
                      title="Editar marca"
                    >
                      <Edit2 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setBrandToDelete({ brand, linkedCount: stats.total })
                      }
                      className="p-2 text-[#7A4E63] hover:text-[#A6203F] hover:bg-[#FDF0F3] rounded-xl transition-colors cursor-pointer"
                      title="Eliminar marca"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* MODAL 1: Create / Edit Brand */}
      {isBrandModalOpen && (
        <div className="fixed inset-0 z-50 overflow-hidden bg-[#592B40]/45 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div
            className="fixed inset-0"
            onClick={() => !isSavingBrand && setIsBrandModalOpen(false)}
          />
          <div className="relative w-full max-w-lg bg-[#FFFDFB] rounded-3xl shadow-2xl overflow-hidden border border-[#DEC0CA]/60 z-10 max-h-[90dvh] flex flex-col animate-in fade-in zoom-in-95 duration-150">
            <div className="p-4 sm:p-5 border-b border-[#DEC0CA]/40 bg-[#FBF5F7] flex items-center justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <span className="text-[11px] uppercase tracking-wider text-[#A84B68] font-semibold">
                  Gestión de Marcas
                </span>
                <h3 className="text-lg font-serif-brand font-semibold text-[#592B40] truncate">
                  {editingBrand ? 'Editar Marca' : 'Agregar Nueva Marca'}
                </h3>
              </div>
              <button
                type="button"
                disabled={isSavingBrand}
                onClick={() => setIsBrandModalOpen(false)}
                aria-label="Cerrar modal de marca"
                className="p-1.5 text-[#7A4E63] hover:text-[#592B40] rounded-full hover:bg-[#F7ECEF] disabled:opacity-40 cursor-pointer shrink-0 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveBrand} className="flex-1 min-h-0 flex flex-col overflow-hidden text-xs">
              <div className="flex-1 min-h-0 overflow-y-auto p-5 sm:p-6 space-y-4">
              <div>
                <label className="block font-semibold text-[#592B40] mb-1">
                  Nombre de la Marca *
                </label>
                <input
                  type="text"
                  required
                  maxLength={120}
                  value={brandFormName}
                  onChange={(e) => setBrandFormName(e.target.value)}
                  placeholder="Ej: Atenea, Ruby Rose, Trendy, Raquel..."
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#FFFDFB] border border-[#DEC0CA]/60 focus:border-[#A84B68] text-[#592B40] placeholder-[#7A4E63]/65 focus:outline-none"
                />
                <p className="text-[11px] text-[#7A4E63] mt-1 flex items-center gap-1">
                  <ExternalLink className="w-3 h-3 text-[#A84B68]" />
                  <span>
                    URL pública: <code className="text-[#A84B68]">/marcas/{previewSlug}</code>
                  </span>
                </p>
              </div>

              {/* Logo Upload */}
              <div>
                <label className="block font-semibold text-[#592B40] mb-1.5">
                  Logotipo de la Marca *
                </label>
                <input
                  id="brand-logo-file-upload"
                  type="file"
                  accept="image/*"
                  onChange={handleLogoUpload}
                  className="hidden"
                />
                <div className="p-4 rounded-2xl bg-[#FBF5F7] border border-[#DEC0CA]/50 flex flex-col sm:flex-row items-center gap-4">
                  <div className="w-24 h-24 rounded-2xl bg-[#FFFDFB] border border-[#DEC0CA]/55 flex items-center justify-center p-2.5 shrink-0 overflow-hidden shadow-2xs">
                    {brandFormLogo ? (
                      <img
                        src={brandFormLogo}
                        alt="Vista previa del logotipo"
                        className="max-w-full max-h-full object-contain"
                      />
                    ) : (
                      <div className="text-center text-[#A84B68]/70 space-y-1">
                        <ImageIcon className="w-7 h-7 mx-auto" />
                        <span className="text-[10px] block">Sin logo</span>
                      </div>
                    )}
                  </div>

                  <div className="flex-1 w-full space-y-2 text-center sm:text-left">
                    <label
                      htmlFor="brand-logo-file-upload"
                      className="btn-dulzara-secondary w-full sm:w-auto inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl font-semibold text-xs cursor-pointer transition-colors"
                    >
                      {isCompressingLogo ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin text-[#A84B68]" />
                          <span>Optimizando logotipo...</span>
                        </>
                      ) : (
                        <>
                          <Upload className="w-4 h-4 text-[#A84B68]" />
                          <span>
                            {brandFormLogo
                              ? 'Cambiar logotipo desde dispositivo'
                              : 'Cargar logotipo desde dispositivo'}
                          </span>
                        </>
                      )}
                    </label>
                    <p className="text-[11px] text-[#7A4E63] leading-snug">
                      Se recomienda PNG o WebP con fondo transparente o limpio. Conserva transparencia y se guarda de forma segura en Firebase.
                    </p>
                  </div>
                </div>
              </div>

              {/* Optional short description */}
              <div>
                <label className="block font-semibold text-[#592B40] mb-1">
                  Descripción breve (Opcional — mejora el SEO de la marca)
                </label>
                <textarea
                  rows={2}
                  maxLength={300}
                  value={brandFormDesc}
                  onChange={(e) => setBrandFormDesc(e.target.value)}
                  placeholder="Ej: Maquillaje colombiano de alta pigmentación, libre de crueldad animal y acabados profesionales."
                  className="w-full px-3.5 py-2 rounded-xl bg-[#FFFDFB] border border-[#DEC0CA]/60 focus:border-[#A84B68] text-[#592B40] placeholder-[#7A4E63]/65 focus:outline-none resize-none"
                />
              </div>

              {/* Live Client Card Preview */}
              {(brandFormName.trim() || brandFormLogo) && (
                <div className="p-3.5 rounded-2xl bg-[#FBF5F7] border border-[#DEC0CA]/50 space-y-2">
                  <span className="text-[10px] uppercase tracking-wider font-semibold text-[#A84B68] flex items-center gap-1">
                    <Sparkles className="w-3 h-3" />
                    Vista previa en la tienda
                  </span>
                  <div className="w-44 bg-[#FFFDFB] rounded-2xl border border-[#DEC0CA]/55 p-3.5 text-center space-y-2 shadow-2xs">
                    <div className="h-14 flex items-center justify-center">
                      {brandFormLogo ? (
                        <img
                          src={brandFormLogo}
                          alt={brandFormName || 'Logo'}
                          className="max-h-full max-w-full object-contain"
                        />
                      ) : (
                        <span className="text-xs text-[#7A4E63]">Logotipo</span>
                      )}
                    </div>
                    <p className="text-xs font-serif-brand font-semibold text-[#592B40] truncate">
                      {brandFormName.trim() || 'Nombre de la marca'}
                    </p>
                  </div>
                </div>
              )}

              {brandFormError && (
                <div className="p-3 rounded-xl bg-[#FDF0F3] border border-[#A6203F]/30 text-[#A6203F] text-xs font-medium">
                  {brandFormError}
                </div>
              )}
              </div>

              <div className="px-5 sm:px-6 py-3.5 border-t border-[#DEC0CA]/40 bg-[#FBF5F7] flex justify-end gap-3 shrink-0">
                <button
                  type="button"
                  disabled={isSavingBrand}
                  onClick={() => setIsBrandModalOpen(false)}
                  className="px-4 py-2 text-xs text-[#7A4E63] hover:text-[#592B40] disabled:opacity-50 cursor-pointer transition-colors"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSavingBrand || isCompressingLogo}
                  className="btn-dulzara-primary px-6 py-2.5 font-semibold text-xs rounded-full transition-all flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                >
                  {isSavingBrand ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Guardando...</span>
                    </>
                  ) : (
                    <span>{editingBrand ? 'Guardar Cambios' : 'Crear Marca'}</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 2: Product Association Manager for a Brand */}
      {managingBrand && (
        <div className="fixed inset-0 z-50 overflow-hidden bg-[#592B40]/45 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5">
          <div
            className="fixed inset-0"
            onClick={() => !isUpdatingAssociations && setManagingBrandId(null)}
          />
          <div className="relative w-full max-w-3xl bg-[#FFFDFB] rounded-3xl shadow-2xl overflow-hidden border border-[#DEC0CA]/60 z-10 max-h-[90dvh] flex flex-col animate-in fade-in zoom-in-95 duration-150">
            {/* Modal Header */}
            <div className="p-4 sm:p-5 border-b border-[#DEC0CA]/40 bg-[#FBF5F7] flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-12 h-12 rounded-xl bg-[#FFFDFB] border border-[#DEC0CA]/55 flex items-center justify-center p-1.5 shrink-0">
                  <img
                    src={managingBrand.logoUrl}
                    alt={managingBrand.name}
                    className="max-w-full max-h-full object-contain"
                  />
                </div>
                <div className="min-w-0">
                  <span className="text-[10.5px] uppercase tracking-wider text-[#A84B68] font-semibold block">
                    Productos de la marca
                  </span>
                  <h3 className="text-base sm:text-lg font-serif-brand font-semibold text-[#592B40] truncate">
                    {managingBrand.name}
                  </h3>
                </div>
              </div>
              <button
                type="button"
                disabled={isUpdatingAssociations}
                onClick={() => setManagingBrandId(null)}
                className="p-1.5 text-[#7A4E63] hover:text-[#592B40] rounded-full hover:bg-[#F7ECEF] cursor-pointer transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Sub-tabs & Search Controls */}
            <div className="px-4 sm:px-6 pt-4 pb-3 border-b border-[#DEC0CA]/35 bg-[#FFFDFB] space-y-3 shrink-0">
              <div className="flex flex-wrap items-center gap-2 p-1 bg-[#F7ECEF] rounded-xl border border-[#DEC0CA]/45 w-fit">
                <button
                  type="button"
                  onClick={() => {
                    setManagerTab('associated');
                    setManagerSearch('');
                    setSelectedAssociatedIds(new Set());
                  }}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-all flex items-center gap-1.5 cursor-pointer ${
                    managerTab === 'associated'
                      ? 'bg-[#FFFDFB] text-[#592B40] shadow-xs font-semibold'
                      : 'text-[#7A4E63] hover:text-[#592B40]'
                  }`}
                >
                  <Link2 className="w-3.5 h-3.5 text-[#A84B68]" />
                  <span>
                    Asociados ({brandProductStats.get(managingBrand.id)?.total || 0})
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setManagerTab('catalog');
                    setManagerSearch('');
                    setSelectedCatalogIds(new Set());
                  }}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-all flex items-center gap-1.5 cursor-pointer ${
                    managerTab === 'catalog'
                      ? 'bg-[#FFFDFB] text-[#592B40] shadow-xs font-semibold'
                      : 'text-[#7A4E63] hover:text-[#592B40]'
                  }`}
                >
                  <Plus className="w-3.5 h-3.5 text-[#A84B68]" />
                  <span>Agregar del catálogo</span>
                </button>
              </div>

              <div className="flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-center">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-[#A84B68] absolute left-3 top-2.5" />
                  <input
                    type="text"
                    placeholder={
                      managerTab === 'associated'
                        ? `Buscar dentro de ${managingBrand.name}...`
                        : 'Buscar productos del catálogo para asociar...'
                    }
                    value={managerSearch}
                    onChange={(e) => setManagerSearch(e.target.value)}
                    className="w-full pl-9 pr-3 py-1.5 text-xs rounded-xl bg-[#FFFDFB] border border-[#DEC0CA]/60 focus:border-[#A84B68] text-[#592B40] placeholder-[#7A4E63]/65 focus:outline-none"
                  />
                </div>

                {managerTab === 'catalog' && (
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={managerCategoryFilter}
                      onChange={(e) => setManagerCategoryFilter(e.target.value)}
                      className="text-xs px-2.5 py-1.5 rounded-xl border border-[#DEC0CA]/60 bg-[#FFFDFB] focus:outline-none text-[#592B40]"
                    >
                      <option value="todos">Todas las categorías</option>
                      {(categories && categories.length > 0
                        ? categories.map((c) => c.name)
                        : [...OFFICIAL_CATEGORIES]
                      ).map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>

                    <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#592B40] cursor-pointer select-none px-2.5 py-1.5 rounded-xl border border-[#DEC0CA]/55 bg-[#FBF5F7]">
                      <input
                        type="checkbox"
                        checked={onlyUnassignedCatalog}
                        onChange={(e) => setOnlyUnassignedCatalog(e.target.checked)}
                        className="rounded text-[#A84B68] accent-[#A84B68] focus:ring-[#A84B68]"
                      />
                      <span>Solo sin marca</span>
                    </label>
                  </div>
                )}
              </div>

              {managerError && (
                <div className="p-2.5 rounded-xl bg-[#FDF0F3] border border-[#A6203F]/30 text-[#A6203F] text-xs font-medium">
                  {managerError}
                </div>
              )}
            </div>

            {/* Product List Area */}
            <div className="overflow-y-auto flex-1 min-h-0 p-4 sm:p-6 space-y-3">
              {managerTab === 'associated' ? (
                associatedProducts.length === 0 ? (
                  <div className="py-10 text-center space-y-3">
                    <p className="text-xs text-[#7A4E63]">
                      {managerSearch.trim()
                        ? `No hay productos en "${managingBrand.name}" que coincidan con "${managerSearch}".`
                        : `Todavía no hay productos asociados a "${managingBrand.name}".`}
                    </p>
                    {!managerSearch.trim() && (
                      <button
                        type="button"
                        onClick={() => setManagerTab('catalog')}
                        className="btn-dulzara-primary px-4 py-2 rounded-full text-xs font-semibold transition-colors cursor-pointer"
                      >
                        Seleccionar productos del catálogo
                      </button>
                    )}
                  </div>
                ) : (
                  <>
                    <div className="flex items-center justify-between text-[11px] text-[#7A4E63] pb-1">
                      <span>
                        Desvincular un producto no lo elimina del catálogo general.
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          if (selectedAssociatedIds.size === associatedProducts.length) {
                            setSelectedAssociatedIds(new Set());
                          } else {
                            setSelectedAssociatedIds(
                              new Set(associatedProducts.map((p) => p.id))
                            );
                          }
                        }}
                        className="text-[#A84B68] font-semibold hover:underline cursor-pointer shrink-0 ml-2"
                      >
                        {selectedAssociatedIds.size === associatedProducts.length
                          ? 'Limpiar selección'
                          : 'Seleccionar visibles'}
                      </button>
                    </div>

                    <div className="divide-y divide-[#DEC0CA]/25 border border-[#DEC0CA]/50 rounded-2xl overflow-hidden bg-[#FFFDFB]">
                      {associatedProducts.map((prod) => {
                        const isChecked = selectedAssociatedIds.has(prod.id);
                        return (
                          <div
                            key={prod.id}
                            className={`p-3 flex items-center justify-between gap-3 transition-colors ${
                              isChecked ? 'bg-[#F7ECEF]/60' : 'hover:bg-[#FBF5F7]'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() =>
                                toggleSelection(prod.id, setSelectedAssociatedIds)
                              }
                              className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer"
                            >
                              <span className="text-[#A84B68] shrink-0">
                                {isChecked ? (
                                  <CheckSquare className="w-4 h-4" />
                                ) : (
                                  <Square className="w-4 h-4 text-[#DEC0CA]" />
                                )}
                              </span>
                              <div className="w-10 h-10 rounded-xl overflow-hidden bg-[#FBF5F7] border border-[#DEC0CA]/40 shrink-0">
                                <BeautyImage
                                  src={prod.imageUrl}
                                  alt={prod.name}
                                  category={prod.category}
                                  className="w-full h-full object-cover"
                                />
                              </div>
                              <div className="min-w-0 flex-1">
                                <span className="text-xs font-semibold text-[#592B40] block truncate">
                                  {prod.name}
                                </span>
                                <span className="text-[11px] text-[#7A4E63] block">
                                  {prod.category} · {formatCOP(prod.price)} · Stock: {prod.stock}
                                </span>
                              </div>
                            </button>

                            <button
                              type="button"
                              disabled={isUpdatingAssociations}
                              onClick={() => handleUnlinkProducts([prod.id])}
                              className="px-2.5 py-1.5 rounded-xl text-[11px] font-medium text-[#7A4E63] hover:text-[#A6203F] hover:bg-[#FDF0F3] border border-[#DEC0CA]/50 hover:border-[#A6203F]/35 transition-colors flex items-center gap-1 shrink-0 cursor-pointer disabled:opacity-50"
                              title="Desvincular de esta marca (el producto sigue en el catálogo general)"
                            >
                              <Unlink className="w-3.5 h-3.5" />
                              <span className="hidden sm:inline">Desvincular</span>
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </>
                )
              ) : availableCatalogProducts.length === 0 ? (
                <div className="py-10 text-center text-xs text-[#7A4E63]">
                  No hay más productos del catálogo disponibles con los filtros actuales.
                </div>
              ) : (
                <>
                  <div className="flex items-center justify-between text-[11px] text-[#7A4E63] pb-1">
                    <span>
                      Selecciona uno o varios productos del catálogo general ({availableCatalogProducts.length} disponibles):
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        if (selectedCatalogIds.size === availableCatalogProducts.length) {
                          setSelectedCatalogIds(new Set());
                        } else {
                          setSelectedCatalogIds(
                            new Set(availableCatalogProducts.map((p) => p.id))
                          );
                        }
                      }}
                      className="text-[#A84B68] font-semibold hover:underline cursor-pointer shrink-0 ml-2"
                    >
                      {selectedCatalogIds.size === availableCatalogProducts.length
                        ? 'Limpiar selección'
                        : 'Seleccionar visibles'}
                    </button>
                  </div>

                  <div className="divide-y divide-[#DEC0CA]/25 border border-[#DEC0CA]/50 rounded-2xl overflow-hidden bg-[#FFFDFB]">
                    {availableCatalogProducts.map((prod) => {
                      const isChecked = selectedCatalogIds.has(prod.id);
                      const currentBrand =
                        prod.isRecognizedBrand && prod.brandId
                          ? brandById.get(prod.brandId)
                          : undefined;

                      return (
                        <button
                          key={prod.id}
                          type="button"
                          onClick={() => toggleSelection(prod.id, setSelectedCatalogIds)}
                          className={`w-full p-3 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
                            isChecked ? 'bg-[#F7ECEF]/60' : 'hover:bg-[#FBF5F7]'
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0 flex-1">
                            <span className="text-[#A84B68] shrink-0">
                              {isChecked ? (
                                <CheckSquare className="w-4 h-4" />
                              ) : (
                                <Square className="w-4 h-4 text-[#DEC0CA]" />
                              )}
                            </span>
                            <div className="w-10 h-10 rounded-xl overflow-hidden bg-[#FBF5F7] border border-[#DEC0CA]/40 shrink-0">
                              <BeautyImage
                                src={prod.imageUrl}
                                alt={prod.name}
                                category={prod.category}
                                className="w-full h-full object-cover"
                              />
                            </div>
                            <div className="min-w-0 flex-1">
                              <span className="text-xs font-semibold text-[#592B40] block truncate">
                                {prod.name}
                              </span>
                              <span className="text-[11px] text-[#7A4E63] block">
                                {prod.category} · {formatCOP(prod.price)} · Stock: {prod.stock}
                              </span>
                            </div>
                          </div>

                          {currentBrand && (
                            <span className="text-[10.5px] font-semibold text-[#A84B68] bg-[#F7ECEF] border border-[#DEC0CA]/55 px-2 py-0.5 rounded-lg shrink-0">
                              Actual: {currentBrand.name}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </>
              )}
            </div>

            {/* Sticky Modal Action Footer */}
            <div className="p-4 border-t border-[#DEC0CA]/40 bg-[#FBF5F7] flex flex-wrap items-center justify-between gap-3 shrink-0">
              {managerTab === 'associated' ? (
                <>
                  <span className="text-xs text-[#7A4E63]">
                    {selectedAssociatedIds.size > 0
                      ? `${selectedAssociatedIds.size} seleccionados`
                      : `${brandProductStats.get(managingBrand.id)?.total || 0} productos vinculados`}
                  </span>
                  <div className="flex items-center gap-2">
                    {selectedAssociatedIds.size > 0 && (
                      <button
                        type="button"
                        disabled={isUpdatingAssociations}
                        onClick={() =>
                          handleUnlinkProducts(Array.from(selectedAssociatedIds))
                        }
                        className="px-4 py-2 rounded-full bg-[#A6203F] hover:bg-[#8C1A35] text-white text-xs font-semibold transition-colors flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                      >
                        {isUpdatingAssociations ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Unlink className="w-3.5 h-3.5" />
                        )}
                        <span>Desvincular ({selectedAssociatedIds.size})</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setManagingBrandId(null)}
                      className="btn-dulzara-dark px-5 py-2 rounded-full text-xs font-semibold cursor-pointer"
                    >
                      Listo
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <span className="text-xs text-[#7A4E63]">
                    {selectedCatalogIds.size > 0
                      ? `${selectedCatalogIds.size} productos listos para asociar`
                      : 'Marca las casillas de los productos que deseas vincular'}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={isUpdatingAssociations || selectedCatalogIds.size === 0}
                      onClick={handleAssignSelected}
                      className="btn-dulzara-primary px-5 py-2 rounded-full text-xs font-semibold transition-all flex items-center gap-1.5 disabled:opacity-45 cursor-pointer"
                    >
                      {isUpdatingAssociations ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>Asociando...</span>
                        </>
                      ) : (
                        <>
                          <Link2 className="w-3.5 h-3.5" />
                          <span>
                            Asociar {selectedCatalogIds.size > 0 ? `(${selectedCatalogIds.size})` : ''} a {managingBrand.name}
                          </span>
                        </>
                      )}
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL 3: Confirm Brand Deletion (Non-Destructive to Products) */}
      {brandToDelete && (
        <div className="fixed inset-0 z-50 overflow-hidden bg-[#592B40]/55 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div
            className="fixed inset-0"
            onClick={() => !isDeletingBrand && setBrandToDelete(null)}
          />
          <div className="relative w-full max-w-md max-h-[90dvh] overflow-y-auto bg-[#FFFDFB] rounded-3xl shadow-2xl border border-[#A6203F]/30 z-10 animate-in fade-in zoom-in-95 duration-150">
            <div className="p-6 text-center space-y-4">
              <div className="w-14 h-14 bg-[#FDF0F3] text-[#A6203F] rounded-full flex items-center justify-center mx-auto border border-[#A6203F]/30 shadow-xs">
                <Trash2 className="w-6 h-6" />
              </div>

              <div>
                <h3 className="text-base font-bold text-[#592B40]">
                  ¿Eliminar la marca «{brandToDelete.brand.name}»?
                </h3>
                <p className="text-xs text-[#7A4E63] mt-1.5 leading-relaxed">
                  {brandToDelete.linkedCount > 0 ? (
                    <>
                      Esta marca tiene{' '}
                      <strong className="text-[#592B40]">
                        {brandToDelete.linkedCount}{' '}
                        {brandToDelete.linkedCount === 1
                          ? 'producto asociado'
                          : 'productos asociados'}
                      </strong>
                      . Al eliminarla, solo se desvincularán de la marca y{' '}
                      <strong className="text-[#215B44]">
                        seguirán intactos en el catálogo general
                      </strong>
                      .
                    </>
                  ) : (
                    'La marca se eliminará de la tienda y de Firebase. Ningún producto del catálogo se verá afectado.'
                  )}
                </p>
              </div>

              <div className="flex items-center gap-3 pt-2">
                <button
                  type="button"
                  disabled={isDeletingBrand}
                  onClick={() => setBrandToDelete(null)}
                  className="btn-dulzara-secondary flex-1 py-2.5 px-4 rounded-xl text-xs font-semibold transition-colors disabled:opacity-50 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={isDeletingBrand}
                  onClick={handleConfirmDeleteBrand}
                  className="flex-1 py-2.5 px-4 rounded-xl text-xs font-semibold text-white bg-[#A6203F] hover:bg-[#8C1A35] transition-colors shadow-xs flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
                >
                  {isDeletingBrand ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Eliminando...</span>
                    </>
                  ) : (
                    <>
                      <Trash2 className="w-4 h-4" />
                      <span>Sí, eliminar marca</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
