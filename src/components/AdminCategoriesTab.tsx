import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronRight,
  Edit2,
  FolderOpen,
  Image as ImageIcon,
  Layers,
  Link2,
  Plus,
  Search,
  Trash2,
  Unlink,
  Upload,
  X,
} from 'lucide-react';
import { CategoryItem, Product, SubcategoryItem } from '../types/store';
import { storeService } from '../services/storeService';
import { formatCOP, matchesSearchQuery } from '../utils/formatters';
import { finalizeAdminImage } from '../utils/imageStorage';

interface AdminCategoriesTabProps {
  categories: CategoryItem[];
  products: Product[];
  externalCreateTrigger?: number;
}

function compressTaxonomyImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (event) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const maxDim = 900;
        let width = img.width;
        let height = img.height;

        if (width > maxDim || height > maxDim) {
          if (width > height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }

        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('No se pudo procesar la imagen.'));
          return;
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);

        let quality = 0.84;
        let dataUrl = canvas.toDataURL('image/jpeg', quality);
        while (dataUrl.length > 180000 && quality > 0.36) {
          quality -= 0.08;
          dataUrl = canvas.toDataURL('image/jpeg', quality);
        }
        if (dataUrl.length > 260000) {
          reject(new Error('La imagen sigue siendo muy pesada. Prueba con una imagen más pequeña.'));
          return;
        }
        resolve(dataUrl);
      };
      img.onerror = () => reject(new Error('No se pudo leer la imagen seleccionada.'));
      img.src = String(event.target?.result || '');
    };
    reader.onerror = () => reject(new Error('Error al cargar el archivo.'));
    reader.readAsDataURL(file);
  });
}

function isProductInCategory(prod: Product, cat: CategoryItem): boolean {
  return (
    prod.categoryId === cat.id ||
    prod.category.trim().toLowerCase() === cat.name.trim().toLowerCase()
  );
}

function isProductInSubcategory(
  prod: Product,
  cat: CategoryItem,
  sub: SubcategoryItem
): boolean {
  if (prod.subcategoryId && prod.subcategoryId === sub.id) return true;
  return (
    isProductInCategory(prod, cat) &&
    (prod.subcategory || '').trim().toLowerCase() === sub.name.trim().toLowerCase()
  );
}

export const AdminCategoriesTab: React.FC<AdminCategoriesTabProps> = ({
  categories,
  products,
  externalCreateTrigger = 0,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [expandedCategoryIds, setExpandedCategoryIds] = useState<Set<string>>(new Set());
  const [statusMessage, setStatusMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  // Category modal state
  const [isCategoryModalOpen, setIsCategoryModalOpen] = useState(false);
  const [editingCategory, setEditingCategory] = useState<CategoryItem | null>(null);
  const [catName, setCatName] = useState('');
  const [catDescription, setCatDescription] = useState('');
  const [catImageUrl, setCatImageUrl] = useState('');

  // Subcategory modal state
  const [subModalParent, setSubModalParent] = useState<CategoryItem | null>(null);
  const [editingSub, setEditingSub] = useState<SubcategoryItem | null>(null);
  const [subName, setSubName] = useState('');
  const [subImageUrl, setSubImageUrl] = useState('');

  // Product association modal state
  const [assocTarget, setAssocTarget] = useState<{
    category: CategoryItem;
    subcategory?: SubcategoryItem;
  } | null>(null);
  const [assocSearch, setAssocSearch] = useState('');
  const [assocSourceCatFilter, setAssocSourceCatFilter] = useState<string>('Todas');
  const [selectedProductIds, setSelectedProductIds] = useState<Set<string>>(new Set());

  // Delete confirmation modal state
  const [deleteTarget, setDeleteTarget] = useState<
    | { type: 'category'; category: CategoryItem; productCount: number }
    | { type: 'subcategory'; category: CategoryItem; subcategory: SubcategoryItem; productCount: number }
    | null
  >(null);

  useEffect(() => {
    if (externalCreateTrigger > 0) {
      openCreateCategory();
    }
  }, [externalCreateTrigger]);

  useEffect(() => {
    const hasOpenModal =
      Boolean(deleteTarget) ||
      Boolean(assocTarget) ||
      Boolean(subModalParent) ||
      isCategoryModalOpen;
    if (!hasOpenModal) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || isBusy) return;
      if (deleteTarget) {
        setDeleteTarget(null);
      } else if (assocTarget) {
        setAssocTarget(null);
      } else if (subModalParent) {
        setSubModalParent(null);
      } else if (isCategoryModalOpen) {
        setIsCategoryModalOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [deleteTarget, assocTarget, subModalParent, isCategoryModalOpen, isBusy]);

  const showNotice = (type: 'success' | 'error', text: string) => {
    setStatusMessage({ type, text });
    setTimeout(() => {
      setStatusMessage((prev) => (prev?.text === text ? null : prev));
    }, 5000);
  };

  const totalSubcategories = useMemo(
    () => categories.reduce((sum, cat) => sum + (cat.subcategories?.length || 0), 0),
    [categories]
  );

  const filteredCategories = useMemo(() => {
    if (!searchTerm.trim()) return categories;
    return categories.filter((cat) => {
      if (matchesSearchQuery(cat.name, searchTerm)) return true;
      if (cat.description && matchesSearchQuery(cat.description, searchTerm)) return true;
      return (cat.subcategories || []).some((sub) =>
        matchesSearchQuery(sub.name, searchTerm)
      );
    });
  }, [categories, searchTerm]);

  const toggleExpand = (catId: string) => {
    setExpandedCategoryIds((prev) => {
      const next = new Set(prev);
      if (next.has(catId)) {
        next.delete(catId);
      } else {
        next.add(catId);
      }
      return next;
    });
  };

  const openCreateCategory = () => {
    setEditingCategory(null);
    setCatName('');
    setCatDescription('');
    setCatImageUrl('');
    setIsCategoryModalOpen(true);
  };

  const openEditCategory = (cat: CategoryItem) => {
    setEditingCategory(cat);
    setCatName(cat.name);
    setCatDescription(cat.description || '');
    setCatImageUrl(cat.imageUrl || '');
    setIsCategoryModalOpen(true);
  };

  const handleCategoryImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressTaxonomyImage(file);
      const { url } = await finalizeAdminImage(compressed, 'dulzara/categories');
      setCatImageUrl(url);
    } catch (err) {
      showNotice(
        'error',
        err instanceof Error ? err.message : 'Error al procesar la imagen.'
      );
    }
    e.target.value = '';
  };

  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isBusy) return;
    if (!catName.trim()) {
      showNotice('error', 'Ingresa un nombre para la categoría.');
      return;
    }
    setIsBusy(true);
    try {
      if (editingCategory) {
        await storeService.updateCategory(editingCategory.id, {
          name: catName.trim(),
          description: catDescription.trim(),
          imageUrl: catImageUrl.trim(),
        });
        showNotice('success', `Categoría "${catName.trim()}" actualizada.`);
      } else {
        const created = await storeService.addCategory({
          name: catName.trim(),
          description: catDescription.trim(),
          imageUrl: catImageUrl.trim(),
        });
        setExpandedCategoryIds((prev) => new Set(prev).add(created.id));
        showNotice('success', `Categoría "${created.name}" creada correctamente.`);
      }
      setIsCategoryModalOpen(false);
    } catch (err) {
      showNotice(
        'error',
        err instanceof Error ? err.message : 'No se pudo guardar la categoría.'
      );
    } finally {
      setIsBusy(false);
    }
  };

  const openCreateSubcategory = (parent: CategoryItem) => {
    setSubModalParent(parent);
    setEditingSub(null);
    setSubName('');
    setSubImageUrl('');
  };

  const openEditSubcategory = (parent: CategoryItem, sub: SubcategoryItem) => {
    setSubModalParent(parent);
    setEditingSub(sub);
    setSubName(sub.name);
    setSubImageUrl(sub.imageUrl || '');
  };

  const handleSubImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressTaxonomyImage(file);
      const { url } = await finalizeAdminImage(compressed, 'dulzara/categories');
      setSubImageUrl(url);
    } catch (err) {
      showNotice(
        'error',
        err instanceof Error ? err.message : 'Error al procesar la imagen.'
      );
    }
    e.target.value = '';
  };

  const handleSaveSubcategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isBusy || !subModalParent) return;
    if (!subName.trim()) {
      showNotice('error', 'Ingresa un nombre para la subcategoría.');
      return;
    }
    setIsBusy(true);
    try {
      if (editingSub) {
        await storeService.updateSubcategory(subModalParent.id, editingSub.id, {
          name: subName.trim(),
          imageUrl: subImageUrl.trim(),
        });
        showNotice('success', `Subcategoría "${subName.trim()}" actualizada.`);
      } else {
        await storeService.addSubcategory(subModalParent.id, {
          name: subName.trim(),
          imageUrl: subImageUrl.trim(),
        });
        setExpandedCategoryIds((prev) => new Set(prev).add(subModalParent.id));
        showNotice(
          'success',
          `Subcategoría "${subName.trim()}" agregada a ${subModalParent.name}.`
        );
      }
      setSubModalParent(null);
    } catch (err) {
      showNotice(
        'error',
        err instanceof Error ? err.message : 'No se pudo guardar la subcategoría.'
      );
    } finally {
      setIsBusy(false);
    }
  };

  const handleMoveCategory = async (index: number, direction: -1 | 1) => {
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= categories.length) return;
    const reordered = [...categories];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(targetIdx, 0, moved);
    setIsBusy(true);
    try {
      await storeService.reorderCategories(reordered.map((c) => c.id));
      showNotice('success', 'Orden de categorías actualizado.');
    } catch (err) {
      showNotice(
        'error',
        err instanceof Error ? err.message : 'No se pudo reordenar las categorías.'
      );
    } finally {
      setIsBusy(false);
    }
  };

  const handleMoveSubcategory = async (
    category: CategoryItem,
    subIndex: number,
    direction: -1 | 1
  ) => {
    const subs = [...(category.subcategories || [])];
    const targetIdx = subIndex + direction;
    if (targetIdx < 0 || targetIdx >= subs.length) return;
    const [moved] = subs.splice(subIndex, 1);
    subs.splice(targetIdx, 0, moved);
    setIsBusy(true);
    try {
      await storeService.reorderSubcategories(
        category.id,
        subs.map((s) => s.id)
      );
      showNotice('success', 'Orden de subcategorías actualizado.');
    } catch (err) {
      showNotice(
        'error',
        err instanceof Error ? err.message : 'No se pudo reordenar las subcategorías.'
      );
    } finally {
      setIsBusy(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setIsBusy(true);
    try {
      if (deleteTarget.type === 'category') {
        const res = await storeService.deleteCategory(deleteTarget.category.id);
        showNotice(
          'success',
          `Categoría "${deleteTarget.category.name}" eliminada. ${
            res.unlinkedCount > 0
              ? `${res.unlinkedCount} producto(s) permanecen intactos en el catálogo.`
              : 'Ningún producto fue eliminado.'
          }`
        );
      } else {
        const res = await storeService.deleteSubcategory(
          deleteTarget.category.id,
          deleteTarget.subcategory.id
        );
        showNotice(
          'success',
          `Subcategoría "${deleteTarget.subcategory.name}" eliminada. ${
            res.unlinkedCount > 0
              ? `${res.unlinkedCount} producto(s) siguen en ${deleteTarget.category.name}.`
              : 'Ningún producto fue eliminado.'
          }`
        );
      }
      setDeleteTarget(null);
    } catch (err) {
      showNotice(
        'error',
        err instanceof Error ? err.message : 'No se pudo eliminar el elemento.'
      );
    } finally {
      setIsBusy(false);
    }
  };

  const openAssociateProducts = (
    category: CategoryItem,
    subcategory?: SubcategoryItem
  ) => {
    setAssocTarget({ category, subcategory });
    setAssocSearch('');
    setAssocSourceCatFilter('Todas');
    setSelectedProductIds(new Set());
  };

  const assocCurrentProducts = useMemo(() => {
    if (!assocTarget) return [];
    return products.filter((p) =>
      assocTarget.subcategory
        ? isProductInSubcategory(p, assocTarget.category, assocTarget.subcategory)
        : isProductInCategory(p, assocTarget.category)
    );
  }, [assocTarget, products]);

  const assocAvailableProducts = useMemo(() => {
    if (!assocTarget) return [];
    return products.filter((p) => {
      const alreadyAssigned = assocTarget.subcategory
        ? isProductInSubcategory(p, assocTarget.category, assocTarget.subcategory)
        : isProductInCategory(p, assocTarget.category);
      if (alreadyAssigned) return false;
      if (
        assocSourceCatFilter !== 'Todas' &&
        p.category.trim().toLowerCase() !== assocSourceCatFilter.trim().toLowerCase()
      ) {
        return false;
      }
      if (assocSearch.trim()) {
        return (
          matchesSearchQuery(p.name, assocSearch) ||
          matchesSearchQuery(p.category, assocSearch) ||
          matchesSearchQuery(p.subcategory || '', assocSearch)
        );
      }
      return true;
    });
  }, [assocTarget, products, assocSourceCatFilter, assocSearch]);

  const toggleProductSelection = (id: string) => {
    setSelectedProductIds((prev) => {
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
    if (!assocTarget || selectedProductIds.size === 0) return;
    setIsBusy(true);
    try {
      const count = await storeService.assignProductsToCategory(
        Array.from(selectedProductIds),
        assocTarget.category.id,
        assocTarget.subcategory?.id
      );
      setSelectedProductIds(new Set());
      showNotice(
        'success',
        `${count} producto(s) asociado(s) a ${assocTarget.category.name}${
          assocTarget.subcategory ? ` › ${assocTarget.subcategory.name}` : ''
        }.`
      );
    } catch (err) {
      showNotice(
        'error',
        err instanceof Error ? err.message : 'No se pudieron asociar los productos.'
      );
    } finally {
      setIsBusy(false);
    }
  };

  const handleUnlinkSubcategoryProduct = async (productId: string) => {
    setIsBusy(true);
    try {
      await storeService.unlinkProductsFromSubcategory([productId]);
      showNotice('success', 'Producto desvinculado de la subcategoría.');
    } catch (err) {
      showNotice(
        'error',
        err instanceof Error ? err.message : 'No se pudo desvincular el producto.'
      );
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & Summary */}
      <div className="bg-white rounded-2xl border border-[#F0D9E0] p-5 sm:p-6 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="font-serif text-xl sm:text-2xl font-bold text-[#382A30] flex items-center gap-2.5">
              <Layers className="w-5 h-5 text-[#B9788B]" />
              Categorías y Subcategorías
            </h2>
            <p className="text-xs sm:text-sm text-[#6B5860] mt-1">
              Organiza el catálogo de Dulzara con categorías principales, subcategorías, imágenes opcionales y orden personalizado. Eliminar una categoría nunca borra sus productos.
            </p>
          </div>
          <button
            type="button"
            onClick={openCreateCategory}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#382A30] hover:bg-[#523E47] text-white text-xs sm:text-sm font-medium transition-colors cursor-pointer shrink-0"
          >
            <Plus className="w-4 h-4" />
            Nueva Categoría
          </button>
        </div>

        {/* Metrics & Search */}
        <div className="mt-5 pt-4 border-t border-[#F4E3E8] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5 text-xs">
            <span className="px-3 py-1.5 rounded-lg bg-[#FDF7F8] border border-[#E8BFCB]/60 text-[#382A30] font-semibold">
              {categories.length} categoría{categories.length === 1 ? '' : 's'}
            </span>
            <span className="px-3 py-1.5 rounded-lg bg-[#FDF7F8] border border-[#E8BFCB]/60 text-[#6B5860] font-medium">
              {totalSubcategories} subcategoría{totalSubcategories === 1 ? '' : 's'}
            </span>
            <span className="px-3 py-1.5 rounded-lg bg-[#FDF7F8] border border-[#E8BFCB]/60 text-[#6B5860] font-medium">
              {products.length} producto{products.length === 1 ? '' : 's'} en catálogo
            </span>
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-[#B9788B] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Buscar categoría o subcategoría..."
              className="w-full pl-9 pr-8 py-2 text-xs sm:text-sm rounded-xl border border-[#E8BFCB] bg-[#FFFDF9] text-[#382A30] placeholder-[#A8929B] focus:outline-none focus:border-[#B9788B]"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#9C828D] hover:text-[#382A30] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {statusMessage && (
          <div
            className={`mt-4 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-medium flex items-center justify-between gap-2 ${
              statusMessage.type === 'success'
                ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                : 'bg-rose-50 text-rose-800 border border-rose-200'
            }`}
          >
            <span>{statusMessage.text}</span>
            <button
              type="button"
              onClick={() => setStatusMessage(null)}
              className="opacity-70 hover:opacity-100 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>

      {/* Category List */}
      {filteredCategories.length === 0 ? (
        <div className="bg-white rounded-2xl border border-[#F0D9E0] p-10 text-center">
          <FolderOpen className="w-10 h-10 text-[#D9A7B6] mx-auto mb-3" />
          <p className="text-sm font-semibold text-[#382A30]">
            {searchTerm
              ? `No se encontraron categorías para "${searchTerm}"`
              : 'Aún no hay categorías registradas'}
          </p>
          <p className="text-xs text-[#7D6670] mt-1">
            Crea categorías principales y organiza subcategorías según el crecimiento del catálogo.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredCategories.map((cat) => {
            const globalIndex = categories.findIndex((c) => c.id === cat.id);
            const catProducts = products.filter((p) => isProductInCategory(p, cat));
            const subs = cat.subcategories || [];
            const isExpanded = expandedCategoryIds.has(cat.id);

            return (
              <div
                key={cat.id}
                className="bg-white rounded-2xl border border-[#F0D9E0] shadow-xs overflow-hidden transition-all"
              >
                {/* Category Row */}
                <div className="p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div className="flex items-start sm:items-center gap-3.5 min-w-0">
                    {/* Reorder arrows */}
                    {!searchTerm && (
                      <div className="flex flex-col gap-1 shrink-0">
                        <button
                          type="button"
                          disabled={isBusy || globalIndex <= 0}
                          onClick={() => handleMoveCategory(globalIndex, -1)}
                          title="Subir categoría"
                          className="p-1 rounded-md border border-[#F0D9E0] text-[#7A616C] hover:bg-[#FDF4F6] disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={isBusy || globalIndex >= categories.length - 1}
                          onClick={() => handleMoveCategory(globalIndex, 1)}
                          title="Bajar categoría"
                          className="p-1 rounded-md border border-[#F0D9E0] text-[#7A616C] hover:bg-[#FDF4F6] disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}

                    {/* Category Cover Thumbnail (custom image or automatic product fallback) */}
                    {(() => {
                      const fallbackImg = catProducts.find((p) => p.imageUrl)?.imageUrl || '';
                      const previewImg = cat.imageUrl || fallbackImg;
                      return (
                        <div className="w-14 h-12 sm:w-16 sm:h-12 rounded-xl border border-[#F0D9E0] bg-[#FDF7F8] flex items-center justify-center overflow-hidden shrink-0">
                          {previewImg ? (
                            <img
                              src={previewImg}
                              alt={cat.name}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <Layers className="w-5 h-5 text-[#C78F9F]" />
                          )}
                        </div>
                      );
                    })()}

                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-serif text-base sm:text-lg font-bold text-[#382A30] truncate">
                          {cat.name}
                        </h3>
                        <span className="text-[11px] font-medium text-[#7A616C] bg-[#FDF7F8] border border-[#E8BFCB]/70 px-2 py-0.5 rounded-md">
                          {catProducts.length} producto{catProducts.length === 1 ? '' : 's'}
                        </span>
                        <span className="text-[11px] font-medium text-[#9A5A6D] bg-[#FCEEF2] px-2 py-0.5 rounded-md">
                          {subs.length} subcategoría{subs.length === 1 ? '' : 's'}
                        </span>
                        {cat.imageUrl ? (
                          <span className="text-[10px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md">
                            Portada personalizada
                          </span>
                        ) : (
                          <span className="text-[10px] font-medium text-[#8B747E] bg-[#FAF5F7] border border-[#EAD4DC] px-2 py-0.5 rounded-md">
                            Foto automática
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-[#8B747E] mt-0.5 truncate">
                        /categorias/{cat.slug}
                        {cat.description ? ` · ${cat.description}` : ''}
                      </p>
                    </div>
                  </div>

                  {/* Category Actions */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => toggleExpand(cat.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E8BFCB] bg-[#FFFDF9] hover:bg-[#FDF4F6] text-xs font-medium text-[#382A30] transition-colors cursor-pointer"
                    >
                      {isExpanded ? (
                        <ChevronDown className="w-3.5 h-3.5 text-[#B9788B]" />
                      ) : (
                        <ChevronRight className="w-3.5 h-3.5 text-[#B9788B]" />
                      )}
                      Subcategorías ({subs.length})
                    </button>

                    <button
                      type="button"
                      onClick={() => openAssociateProducts(cat)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E8BFCB] bg-white hover:bg-[#FDF4F6] text-xs font-medium text-[#382A30] transition-colors cursor-pointer"
                    >
                      <Link2 className="w-3.5 h-3.5 text-[#B9788B]" />
                      Productos
                    </button>

                    <button
                      type="button"
                      onClick={() => openEditCategory(cat)}
                      title="Editar categoría"
                      className="p-2 rounded-lg border border-[#F0D9E0] text-[#6B5860] hover:text-[#382A30] hover:bg-[#FDF4F6] transition-colors cursor-pointer"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        setDeleteTarget({
                          type: 'category',
                          category: cat,
                          productCount: catProducts.length,
                        })
                      }
                      title="Eliminar categoría"
                      className="p-2 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Expandable Subcategories Panel */}
                {isExpanded && (
                  <div className="border-t border-[#F4E3E8] bg-[#FFFDF9] px-4 sm:px-6 py-4">
                    <div className="flex items-center justify-between gap-2 mb-3">
                      <span className="text-xs font-semibold uppercase tracking-wider text-[#8B747E]">
                        Subcategorías de {cat.name}
                      </span>
                      <button
                        type="button"
                        onClick={() => openCreateSubcategory(cat)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#F7E5E9] hover:bg-[#E8BFCB]/60 text-[#382A30] text-xs font-semibold transition-colors cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5 text-[#9A5A6D]" />
                        Agregar subcategoría
                      </button>
                    </div>

                    {subs.length === 0 ? (
                      <p className="text-xs text-[#8B747E] italic py-2">
                        Aún no hay subcategorías en {cat.name}. Puedes crear subcategorías para organizar mejor los productos.
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {subs.map((sub, subIdx) => {
                          const subProductCount = products.filter((p) =>
                            isProductInSubcategory(p, cat, sub)
                          ).length;

                          return (
                            <div
                              key={sub.id}
                              className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 rounded-xl bg-white border border-[#F0D9E0]"
                            >
                              <div className="flex items-center gap-3 min-w-0">
                                <div className="flex flex-col gap-0.5 shrink-0">
                                  <button
                                    type="button"
                                    disabled={isBusy || subIdx <= 0}
                                    onClick={() => handleMoveSubcategory(cat, subIdx, -1)}
                                    className="p-0.5 rounded border border-[#F0D9E0] text-[#7A616C] hover:bg-[#FDF4F6] disabled:opacity-30 cursor-pointer"
                                    title="Subir"
                                  >
                                    <ArrowUp className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isBusy || subIdx >= subs.length - 1}
                                    onClick={() => handleMoveSubcategory(cat, subIdx, 1)}
                                    className="p-0.5 rounded border border-[#F0D9E0] text-[#7A616C] hover:bg-[#FDF4F6] disabled:opacity-30 cursor-pointer"
                                    title="Bajar"
                                  >
                                    <ArrowDown className="w-3 h-3" />
                                  </button>
                                </div>

                                <div className="w-9 h-9 rounded-lg border border-[#F0D9E0] bg-[#FDF7F8] flex items-center justify-center overflow-hidden shrink-0">
                                  {sub.imageUrl ? (
                                    <img
                                      src={sub.imageUrl}
                                      alt={sub.name}
                                      className="w-full h-full object-cover"
                                    />
                                  ) : (
                                    <ImageIcon className="w-4 h-4 text-[#D3A6B3]" />
                                  )}
                                </div>

                                <div className="min-w-0">
                                  <p className="text-sm font-semibold text-[#382A30] truncate">
                                    {sub.name}
                                  </p>
                                  <p className="text-[11px] text-[#8B747E]">
                                    {subProductCount} producto{subProductCount === 1 ? '' : 's'}
                                  </p>
                                </div>
                              </div>

                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => openAssociateProducts(cat, sub)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#E8BFCB] bg-[#FFFDF9] hover:bg-[#FDF4F6] text-[11px] font-medium text-[#382A30] cursor-pointer"
                                >
                                  <Link2 className="w-3 h-3 text-[#B9788B]" />
                                  Asociar productos
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openEditSubcategory(cat, sub)}
                                  className="p-1.5 rounded-lg border border-[#F0D9E0] text-[#6B5860] hover:bg-[#FDF4F6] cursor-pointer"
                                  title="Editar subcategoría"
                                >
                                  <Edit2 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setDeleteTarget({
                                      type: 'subcategory',
                                      category: cat,
                                      subcategory: sub,
                                      productCount: subProductCount,
                                    })
                                  }
                                  className="p-1.5 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 cursor-pointer"
                                  title="Eliminar subcategoría"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Create / Edit Category Modal */}
      {isCategoryModalOpen && (
        <div className="fixed inset-0 z-50 overflow-hidden bg-[#382A30]/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div
            className="fixed inset-0"
            onClick={() => !isBusy && setIsCategoryModalOpen(false)}
            aria-hidden="true"
          />
          <div className="relative z-10 bg-[#FFFDF9] rounded-2xl border border-[#F0D9E0] shadow-xl w-full max-w-md max-h-[90dvh] flex flex-col overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#F4E3E8] bg-[#FFFDF9] flex items-center justify-between gap-3 shrink-0">
              <h3 className="font-serif text-lg font-bold text-[#382A30] truncate">
                {editingCategory ? 'Editar Categoría' : 'Nueva Categoría'}
              </h3>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => setIsCategoryModalOpen(false)}
                aria-label="Cerrar modal de categoría"
                className="p-1.5 rounded-full text-[#8B747E] hover:text-[#382A30] hover:bg-[#F7E5E9]/60 disabled:opacity-40 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveCategory} className="flex-1 min-h-0 flex flex-col overflow-hidden">
              <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-3.5">
                <div>
                  <label className="block text-xs font-semibold text-[#382A30] mb-1.5">
                    Nombre de la categoría *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={80}
                    value={catName}
                    onChange={(e) => setCatName(e.target.value)}
                    placeholder="Ej: Rostro, Skincare, Cejas..."
                    className="w-full px-3.5 py-2 rounded-xl border border-[#E8BFCB] bg-white text-sm text-[#382A30] focus:outline-none focus:border-[#B9788B]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#382A30] mb-1.5">
                    Descripción corta (opcional)
                  </label>
                  <textarea
                    rows={2}
                    maxLength={280}
                    value={catDescription}
                    onChange={(e) => setCatDescription(e.target.value)}
                    placeholder="Breve resumen para el catálogo y SEO..."
                    className="w-full px-3.5 py-2 rounded-xl border border-[#E8BFCB] bg-white text-sm text-[#382A30] focus:outline-none focus:border-[#B9788B] resize-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#382A30] mb-1.5">
                    Imagen de portada para la página de Categorías (opcional)
                  </label>

                  {/* Compact Live Editorial Card Preview before saving */}
                  <div className="max-w-[240px] mx-auto rounded-2xl border border-[#E8BFCB] bg-white overflow-hidden mb-3 shadow-2xs">
                    <div className="aspect-[4/3] w-full bg-[#FAF2F4] flex items-center justify-center overflow-hidden relative">
                      {catImageUrl ? (
                        <img
                          src={catImageUrl}
                          alt="Vista previa de portada"
                          className="w-full h-full object-cover object-center"
                        />
                      ) : (
                        <div className="flex flex-col items-center justify-center text-center px-3 gap-1 text-[#9A5A6D]/80">
                          <ImageIcon className="w-6 h-6 text-[#C78F9F]" />
                          <span className="text-[11px] font-medium">
                            Sin imagen personalizada
                          </span>
                          <span className="text-[10px] text-[#8B747E] leading-snug">
                            Se usará una foto de producto automáticamente.
                          </span>
                        </div>
                      )}
                    </div>
                    <div className="px-3 py-2 bg-white border-t border-[#F4E3E8] flex items-center justify-between gap-2">
                      <span className="text-xs font-serif font-semibold text-[#382A30] truncate">
                        {catName.trim() || 'Nombre de la categoría'}
                      </span>
                      <span className="text-[10px] font-medium text-[#9A5A6D] shrink-0">
                        Vista previa
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#E8BFCB] bg-white hover:bg-[#FDF4F6] text-xs font-semibold text-[#382A30] cursor-pointer transition-colors">
                      <Upload className="w-3.5 h-3.5 text-[#B9788B]" />
                      {catImageUrl ? 'Cambiar imagen' : 'Subir imagen'}
                      <input
                        type="file"
                        accept="image/*"
                        onChange={handleCategoryImageUpload}
                        className="hidden"
                      />
                    </label>
                    {catImageUrl && (
                      <button
                        type="button"
                        onClick={() => setCatImageUrl('')}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-rose-200 text-rose-600 text-xs font-medium hover:bg-rose-50 cursor-pointer transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Eliminar imagen
                      </button>
                    )}
                  </div>
                  <p className="text-[11px] text-[#8B747E] mt-1.5 leading-relaxed">
                    Recomendado: fotografía horizontal (4:3). En computador y tablet se mostrará esta portada a pantalla completa en la tarjeta; en el menú móvil se muestra automáticamente una miniatura de producto.
                  </p>
                </div>
              </div>

              <div className="px-5 py-3.5 border-t border-[#F4E3E8] bg-[#FFFDF9] flex items-center justify-end gap-2 shrink-0">
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => setIsCategoryModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-[#E8BFCB] text-xs font-medium text-[#6B5860] hover:bg-[#FDF4F6] disabled:opacity-40 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isBusy}
                  className="px-5 py-2 rounded-xl bg-[#382A30] hover:bg-[#523E47] text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
                >
                  {isBusy
                    ? 'Guardando...'
                    : editingCategory
                    ? 'Guardar cambios'
                    : 'Crear categoría'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Create / Edit Subcategory Modal */}
      {subModalParent && (
        <div className="fixed inset-0 z-50 overflow-hidden bg-[#382A30]/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div
            className="fixed inset-0"
            onClick={() => !isBusy && setSubModalParent(null)}
            aria-hidden="true"
          />
          <div className="relative z-10 bg-[#FFFDF9] rounded-2xl border border-[#F0D9E0] shadow-xl w-full max-w-md max-h-[90dvh] flex flex-col overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#F4E3E8] bg-[#FFFDF9] flex items-center justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <h3 className="font-serif text-lg font-bold text-[#382A30] truncate">
                  {editingSub ? 'Editar Subcategoría' : 'Nueva Subcategoría'}
                </h3>
                <p className="text-xs text-[#8B747E] truncate">
                  Categoría principal: <strong className="text-[#382A30]">{subModalParent.name}</strong>
                </p>
              </div>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => setSubModalParent(null)}
                aria-label="Cerrar modal de subcategoría"
                className="p-1.5 rounded-full text-[#8B747E] hover:text-[#382A30] hover:bg-[#F7E5E9]/60 disabled:opacity-40 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveSubcategory} className="flex-1 min-h-0 flex flex-col overflow-hidden">
              <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-[#382A30] mb-1.5">
                    Nombre de la subcategoría *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={80}
                    value={subName}
                    onChange={(e) => setSubName(e.target.value)}
                    placeholder="Ej: Bases, Rubores, Sérums, Brochas..."
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#E8BFCB] bg-white text-sm text-[#382A30] focus:outline-none focus:border-[#B9788B]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#382A30] mb-1.5">
                    Imagen de la subcategoría (opcional)
                  </label>
                  <div className="flex items-center gap-3.5 p-3 rounded-xl border border-[#F0D9E0] bg-white">
                    <div className="w-20 h-20 rounded-xl border border-[#E8BFCB] bg-[#FAF2F4] flex items-center justify-center overflow-hidden shrink-0">
                      {subImageUrl ? (
                        <img
                          src={subImageUrl}
                          alt="Vista previa subcategoría"
                          className="w-full h-full object-cover object-center"
                        />
                      ) : (
                        <ImageIcon className="w-6 h-6 text-[#C78F9F]" />
                      )}
                    </div>
                    <div className="space-y-2 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#E8BFCB] bg-white hover:bg-[#FDF4F6] text-xs font-semibold text-[#382A30] cursor-pointer transition-colors">
                          <Upload className="w-3.5 h-3.5 text-[#B9788B]" />
                          {subImageUrl ? 'Cambiar imagen' : 'Subir imagen'}
                          <input
                            type="file"
                            accept="image/*"
                            onChange={handleSubImageUpload}
                            className="hidden"
                          />
                        </label>
                        {subImageUrl && (
                          <button
                            type="button"
                            onClick={() => setSubImageUrl('')}
                            className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl border border-rose-200 text-rose-600 text-xs font-medium hover:bg-rose-50 cursor-pointer transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Eliminar
                          </button>
                        )}
                      </div>
                      <p className="text-[11px] text-[#8B747E] leading-snug">
                        Vista previa en tiempo real antes de guardar.
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              <div className="px-5 py-3.5 border-t border-[#F4E3E8] bg-[#FFFDF9] flex items-center justify-end gap-2 shrink-0">
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => setSubModalParent(null)}
                  className="px-4 py-2 rounded-xl border border-[#E8BFCB] text-xs font-medium text-[#6B5860] hover:bg-[#FDF4F6] disabled:opacity-40 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isBusy}
                  className="px-5 py-2 rounded-xl bg-[#382A30] hover:bg-[#523E47] text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
                >
                  {isBusy
                    ? 'Guardando...'
                    : editingSub
                    ? 'Guardar cambios'
                    : 'Agregar subcategoría'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Multi-Select Product Association Modal */}
      {assocTarget && (
        <div className="fixed inset-0 z-50 overflow-hidden bg-[#382A30]/55 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div
            className="fixed inset-0"
            onClick={() => !isBusy && setAssocTarget(null)}
            aria-hidden="true"
          />
          <div className="relative z-10 bg-[#FFFDF9] rounded-2xl border border-[#F0D9E0] shadow-xl w-full max-w-3xl max-h-[90dvh] flex flex-col overflow-hidden">
            <div className="px-5 sm:px-6 py-4 border-b border-[#F4E3E8] bg-[#FFFDF9] flex items-center justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <h3 className="font-serif text-lg font-bold text-[#382A30] truncate">
                  Productos en {assocTarget.category.name}
                  {assocTarget.subcategory ? ` › ${assocTarget.subcategory.name}` : ''}
                </h3>
                <p className="text-xs text-[#7A616C] mt-0.5">
                  Selecciona múltiples productos del catálogo para clasificarlos aquí sin duplicar registros ni inventario.
                </p>
              </div>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => setAssocTarget(null)}
                aria-label="Cerrar modal de productos"
                className="p-1.5 rounded-full text-[#8B747E] hover:text-[#382A30] hover:bg-[#F7E5E9]/60 disabled:opacity-40 cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto p-5 sm:p-6 space-y-6">
              {/* Currently associated products */}
              <div>
                <h4 className="text-xs font-semibold uppercase tracking-wider text-[#8B747E] mb-2.5">
                  Actualmente asociados ({assocCurrentProducts.length})
                </h4>
                {assocCurrentProducts.length === 0 ? (
                  <p className="text-xs text-[#9C828D] bg-white border border-dashed border-[#E8BFCB] rounded-xl p-4 text-center">
                    Todavía no hay productos asignados aquí.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-48 overflow-y-auto pr-1">
                    {assocCurrentProducts.map((prod) => (
                      <div
                        key={prod.id}
                        className="flex items-center justify-between gap-2.5 p-2.5 rounded-xl bg-white border border-[#F0D9E0]"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <img
                            src={prod.imageUrl}
                            alt={prod.name}
                            className="w-9 h-9 rounded-lg object-cover border border-[#F0D9E0] shrink-0"
                          />
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-[#382A30] truncate">
                              {prod.name}
                            </p>
                            <p className="text-[11px] text-[#8B747E] truncate">
                              {formatCOP(prod.price)}
                              {prod.subcategory ? ` · ${prod.subcategory}` : ''}
                            </p>
                          </div>
                        </div>
                        {assocTarget.subcategory && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleUnlinkSubcategoryProduct(prod.id)}
                            title="Quitar de esta subcategoría"
                            className="p-1.5 rounded-lg text-[#9A5A6D] hover:bg-[#FDF4F6] cursor-pointer shrink-0"
                          >
                            <Unlink className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Add products via multi-select */}
              <div className="pt-4 border-t border-[#F4E3E8]">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 mb-3">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-[#8B747E]">
                    Agregar productos del catálogo
                  </h4>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-[#B9788B] absolute left-2.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={assocSearch}
                        onChange={(e) => setAssocSearch(e.target.value)}
                        placeholder="Buscar producto..."
                        className="pl-8 pr-3 py-1.5 text-xs rounded-lg border border-[#E8BFCB] bg-white text-[#382A30] focus:outline-none focus:border-[#B9788B]"
                      />
                    </div>
                    <select
                      value={assocSourceCatFilter}
                      onChange={(e) => setAssocSourceCatFilter(e.target.value)}
                      className="px-2.5 py-1.5 text-xs rounded-lg border border-[#E8BFCB] bg-white text-[#382A30] focus:outline-none focus:border-[#B9788B]"
                    >
                      <option value="Todas">Todas las categorías</option>
                      {categories.map((c) => (
                        <option key={c.id} value={c.name}>
                          {c.name}
                        </option>
                      ))}
                      <option value="General">General</option>
                    </select>
                  </div>
                </div>

                {assocAvailableProducts.length === 0 ? (
                  <p className="text-xs text-[#9C828D] text-center py-6 bg-white rounded-xl border border-[#F0D9E0]">
                    No hay más productos disponibles con el filtro actual.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-64 overflow-y-auto pr-1">
                    {assocAvailableProducts.map((prod) => {
                      const isChecked = selectedProductIds.has(prod.id);
                      return (
                        <button
                          key={prod.id}
                          type="button"
                          onClick={() => toggleProductSelection(prod.id)}
                          className={`flex items-center gap-2.5 p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                            isChecked
                              ? 'bg-[#FDF4F6] border-[#B9788B] shadow-xs'
                              : 'bg-white border-[#F0D9E0] hover:border-[#E8BFCB]'
                          }`}
                        >
                          <span
                            className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 ${
                              isChecked
                                ? 'bg-[#382A30] border-[#382A30] text-white'
                                : 'border-[#D5B7C1] bg-white'
                            }`}
                          >
                            {isChecked && <Check className="w-3 h-3" />}
                          </span>
                          <img
                            src={prod.imageUrl}
                            alt={prod.name}
                            className="w-9 h-9 rounded-lg object-cover border border-[#F0D9E0] shrink-0"
                          />
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-semibold text-[#382A30] truncate">
                              {prod.name}
                            </p>
                            <p className="text-[11px] text-[#8B747E] truncate">
                              {prod.category}
                              {prod.subcategory ? ` › ${prod.subcategory}` : ''} ·{' '}
                              {formatCOP(prod.price)}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            <div className="px-5 sm:px-6 py-3.5 border-t border-[#F4E3E8] bg-white flex items-center justify-between gap-3 shrink-0">
              <span className="text-xs text-[#6B5860]">
                {selectedProductIds.size} producto(s) seleccionado(s)
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => setAssocTarget(null)}
                  className="px-4 py-2 rounded-xl border border-[#E8BFCB] text-xs font-medium text-[#6B5860] hover:bg-[#FDF4F6] disabled:opacity-40 cursor-pointer"
                >
                  Cerrar
                </button>
                <button
                  type="button"
                  disabled={isBusy || selectedProductIds.size === 0}
                  onClick={handleAssignSelected}
                  className="px-5 py-2 rounded-xl bg-[#382A30] hover:bg-[#523E47] text-white text-xs font-semibold disabled:opacity-40 cursor-pointer"
                >
                  {isBusy
                    ? 'Asociando...'
                    : `Asociar (${selectedProductIds.size})`}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Safe Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 overflow-hidden bg-[#382A30]/55 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div
            className="fixed inset-0"
            onClick={() => !isBusy && setDeleteTarget(null)}
            aria-hidden="true"
          />
          <div className="relative z-10 bg-[#FFFDF9] rounded-2xl border border-[#F0D9E0] shadow-xl w-full max-w-md max-h-[90dvh] overflow-y-auto p-6">
            <h3 className="font-serif text-lg font-bold text-[#382A30]">
              {deleteTarget.type === 'category'
                ? `¿Eliminar la categoría "${deleteTarget.category.name}"?`
                : `¿Eliminar la subcategoría "${deleteTarget.subcategory.name}"?`}
            </h3>
            <p className="text-xs sm:text-sm text-[#6B5860] mt-2 leading-relaxed">
              {deleteTarget.type === 'category' ? (
                <>
                  Esta acción eliminará la categoría y sus subcategorías asociadas.{' '}
                  <strong className="text-[#382A30]">
                    Los {deleteTarget.productCount} producto(s) vinculados NO serán eliminados
                  </strong>{' '}
                  y permanecerán intactos en el catálogo general.
                </>
              ) : (
                <>
                  Esta acción eliminará la subcategoría dentro de{' '}
                  <strong>{deleteTarget.category.name}</strong>.{' '}
                  <strong className="text-[#382A30]">
                    Los {deleteTarget.productCount} producto(s) vinculados NO serán eliminados
                  </strong>{' '}
                  y seguirán perteneciendo a {deleteTarget.category.name}.
                </>
              )}
            </p>
            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={isBusy}
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 rounded-xl border border-[#E8BFCB] text-xs font-medium text-[#6B5860] hover:bg-[#FDF4F6] disabled:opacity-40 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={handleConfirmDelete}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
              >
                {isBusy ? 'Eliminando...' : 'Sí, eliminar'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
