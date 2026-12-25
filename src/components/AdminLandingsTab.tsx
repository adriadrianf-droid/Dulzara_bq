import React, { useEffect, useMemo, useState } from 'react';
import {
  Plus,
  Edit2,
  Trash2,
  Sparkles,
  Loader2,
  X,
  RefreshCw,
  Copy,
  ExternalLink,
  Search,
  CheckSquare,
  Square,
} from 'lucide-react';
import type { Product, PromoLanding } from '../types/store';
import { getFirestoreSdk } from '../services/lazyFirestore';
import { formatCOP, matchesSearchQuery } from '../utils/formatters';
import { CANONICAL_ORIGIN, toSlug } from '../utils/seo';

interface AdminLandingsTabProps {
  products: Product[];
  onShowFeedback?: (message: string, variant?: 'success' | 'error') => void;
}

const SLUG_REGEX = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const COUPON_REGEX = /^[A-Z0-9-]{3,32}$/;

function toDatetimeLocal(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export const AdminLandingsTab: React.FC<AdminLandingsTabProps> = ({
  products,
  onShowFeedback,
}) => {
  const [landings, setLandings] = useState<PromoLanding[]>([]);
  const [availableCoupons, setAvailableCoupons] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingSlug, setEditingSlug] = useState<string | null>(null);
  const [editingCreatedAt, setEditingCreatedAt] = useState<string | null>(null);

  const [slug, setSlug] = useState('');
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [heroImageUrl, setHeroImageUrl] = useState('');
  const [productIds, setProductIds] = useState<string[]>([]);
  const [productSearch, setProductSearch] = useState('');
  const [couponCode, setCouponCode] = useState('');
  const [ctaText, setCtaText] = useState('Agregar todo y pedir');
  const [badgeText, setBadgeText] = useState('Promo TikTok');
  const [active, setActive] = useState(true);
  const [startsAt, setStartsAt] = useState('');
  const [expiresAt, setExpiresAt] = useState('');

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const { db, collection, getDocs } = await getFirestoreSdk();
      const [landingsSnap, couponsSnap] = await Promise.all([
        getDocs(collection(db, 'landings')),
        getDocs(collection(db, 'coupons')).catch(() => null),
      ]);
      const list: PromoLanding[] = landingsSnap.docs
        .map((d) => {
          const data = d.data() as Partial<PromoLanding>;
          return {
            slug: String(data.slug || d.id),
            title: String(data.title || ''),
            ...(data.subtitle ? { subtitle: String(data.subtitle) } : {}),
            heroImageUrl: String(data.heroImageUrl || ''),
            productIds: Array.isArray(data.productIds) ? data.productIds.map(String) : [],
            ...(data.couponCode ? { couponCode: String(data.couponCode).toUpperCase() } : {}),
            ctaText: String(data.ctaText || 'Agregar todo y pedir'),
            ...(data.badgeText ? { badgeText: String(data.badgeText) } : {}),
            active: Boolean(data.active),
            ...(data.startsAt ? { startsAt: String(data.startsAt) } : {}),
            ...(data.expiresAt ? { expiresAt: String(data.expiresAt) } : {}),
            createdAt: String(data.createdAt || ''),
            updatedAt: String(data.updatedAt || ''),
          };
        })
        .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
      setLandings(list);
      if (couponsSnap) {
        setAvailableCoupons(couponsSnap.docs.map((d) => d.id.toUpperCase()).sort());
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudieron cargar las landings.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, []);

  const filteredProducts = useMemo(() => {
    if (!productSearch.trim()) return products.slice(0, 40);
    return products.filter((p) => matchesSearchQuery(`${p.name} ${p.category}`, productSearch)).slice(0, 40);
  }, [products, productSearch]);

  const openCreate = () => {
    setEditingSlug(null);
    setEditingCreatedAt(null);
    setSlug('');
    setTitle('');
    setSubtitle('');
    setHeroImageUrl('');
    setProductIds([]);
    setProductSearch('');
    setCouponCode('');
    setCtaText('Agregar todo y pedir');
    setBadgeText('Promo TikTok');
    setActive(true);
    setStartsAt('');
    setExpiresAt('');
    setIsModalOpen(true);
  };

  const openEdit = (l: PromoLanding) => {
    setEditingSlug(l.slug);
    setEditingCreatedAt(l.createdAt || new Date().toISOString());
    setSlug(l.slug);
    setTitle(l.title);
    setSubtitle(l.subtitle || '');
    setHeroImageUrl(l.heroImageUrl);
    setProductIds(l.productIds);
    setProductSearch('');
    setCouponCode(l.couponCode || '');
    setCtaText(l.ctaText || 'Agregar todo y pedir');
    setBadgeText(l.badgeText || '');
    setActive(l.active);
    setStartsAt(toDatetimeLocal(l.startsAt));
    setExpiresAt(toDatetimeLocal(l.expiresAt));
    setIsModalOpen(true);
  };

  const toggleProduct = (id: string) => {
    setProductIds((prev) => {
      if (prev.includes(id)) return prev.filter((item) => item !== id);
      if (prev.length >= 12) {
        onShowFeedback?.('Máximo 12 productos por landing.', 'error');
        return prev;
      }
      return [...prev, id];
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanSlug = toSlug(slug || title).slice(0, 80);
    if (!SLUG_REGEX.test(cleanSlug)) {
      onShowFeedback?.('Slug inválido: usa solo minúsculas, números y guiones.', 'error');
      return;
    }
    if (!title.trim()) {
      onShowFeedback?.('Ingresa un título para la landing.', 'error');
      return;
    }
    const cleanImg = heroImageUrl.trim();
    if (!/^https:\/\/.+/.test(cleanImg) || cleanImg.length > 1000) {
      onShowFeedback?.('La imagen principal debe ser una URL HTTPS válida (máx. 1000 caracteres).', 'error');
      return;
    }
    if (productIds.length === 0) {
      onShowFeedback?.('Selecciona al menos 1 producto para el combo.', 'error');
      return;
    }
    const cleanCoupon = couponCode.trim().toUpperCase();
    if (cleanCoupon && !COUPON_REGEX.test(cleanCoupon)) {
      onShowFeedback?.('Código de cupón inválido (3-32 caracteres A-Z, 0-9, guiones).', 'error');
      return;
    }

    const nowIso = new Date().toISOString();
    const payload: PromoLanding = {
      slug: cleanSlug,
      title: title.trim().slice(0, 120),
      ...(subtitle.trim() ? { subtitle: subtitle.trim().slice(0, 300) } : {}),
      heroImageUrl: cleanImg,
      productIds,
      ...(cleanCoupon ? { couponCode: cleanCoupon } : {}),
      ctaText: (ctaText.trim() || 'Agregar todo y pedir').slice(0, 40),
      ...(badgeText.trim() ? { badgeText: badgeText.trim().slice(0, 40) } : {}),
      active,
      ...(startsAt ? { startsAt: new Date(startsAt).toISOString() } : {}),
      ...(expiresAt ? { expiresAt: new Date(expiresAt).toISOString() } : {}),
      createdAt: editingCreatedAt || nowIso,
      updatedAt: nowIso,
    };

    setSaving(true);
    try {
      const { db, doc, setDoc } = await getFirestoreSdk();
      await setDoc(doc(db, 'landings', cleanSlug), payload);
      setIsModalOpen(false);
      await loadData();
      onShowFeedback?.(`Landing /promo/${cleanSlug} guardada.`);
    } catch (err) {
      onShowFeedback?.(
        err instanceof Error ? err.message : 'No se pudo guardar la landing.',
        'error'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (targetSlug: string) => {
    if (!window.confirm(`¿Eliminar la landing /promo/${targetSlug}?`)) return;
    try {
      const { db, doc, deleteDoc } = await getFirestoreSdk();
      await deleteDoc(doc(db, 'landings', targetSlug));
      setLandings((prev) => prev.filter((l) => l.slug !== targetSlug));
      onShowFeedback?.(`Landing /promo/${targetSlug} eliminada.`);
    } catch (err) {
      onShowFeedback?.(
        err instanceof Error ? err.message : 'No se pudo eliminar la landing.',
        'error'
      );
    }
  };

  const copyCampaignUrl = async (targetSlug: string, source: 'tiktok' | 'instagram') => {
    const url = `${CANONICAL_ORIGIN}/promo/${targetSlug}?utm_source=${source}&utm_medium=social&utm_campaign=${encodeURIComponent(targetSlug)}`;
    try {
      await navigator.clipboard.writeText(url);
      onShowFeedback?.(`Enlace de ${source === 'tiktok' ? 'TikTok' : 'Instagram'} copiado.`);
    } catch {
      onShowFeedback?.(url);
    }
  };

  return (
    <div className="space-y-4">
      <div className="bg-[#FFFDFB] border border-[#DEC0CA]/55 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-serif-brand font-semibold text-[#592B40]">
            Landings de alta conversión (TikTok y Reels)
          </h3>
          <p className="text-xs text-[#7A4E63]">
            Páginas ultrarrápidas <code>/promo/:slug</code> con compra en 1 toque y atribución UTM lista.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadData()}
            className="px-3 py-2 rounded-xl border border-[#DEC0CA]/65 text-xs font-semibold text-[#592B40] hover:bg-[#F7ECEF] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Actualizar</span>
          </button>
          <button
            type="button"
            onClick={openCreate}
            className="btn-dulzara-primary px-4 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Nueva landing</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-[#FDF0F3] border border-[#A6203F]/30 text-xs text-[#A6203F]">
          {error}
        </div>
      )}

      {loading ? (
        <div className="py-12 text-center text-xs text-[#7A4E63] flex items-center justify-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin text-[#A84B68]" />
          <span>Cargando landings...</span>
        </div>
      ) : landings.length === 0 ? (
        <div className="bg-[#FFFDFB] border border-[#DEC0CA]/55 rounded-2xl p-8 text-center space-y-2">
          <Sparkles className="w-7 h-7 text-[#A84B68] mx-auto" />
          <p className="text-sm font-semibold text-[#592B40]">No tienes landings de promo aún</p>
          <p className="text-xs text-[#7A4E63]">
            Crea combos rápidos para enlazar desde tu bio o videos virales de TikTok e Instagram Reels.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {landings.map((l) => (
            <div
              key={l.slug}
              className="bg-[#FFFDFB] border border-[#DEC0CA]/55 rounded-2xl p-4 flex flex-col justify-between gap-3"
            >
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-semibold text-[#A84B68]">/promo/{l.slug}</span>
                  <span
                    className={`text-[10.5px] font-semibold px-2.5 py-0.5 rounded-full border ${
                      l.active
                        ? 'bg-[#E8F3EC] text-[#215B44] border-[#215B44]/30'
                        : 'bg-[#F7ECEF] text-[#7A4E63] border-[#DEC0CA]/60'
                    }`}
                  >
                    {l.active ? 'Activa' : 'Inactiva'}
                  </span>
                </div>
                <h4 className="text-sm font-serif-brand font-semibold text-[#592B40]">{l.title}</h4>
                <p className="text-[11px] text-[#7A4E63]">
                  {l.productIds.length} producto{l.productIds.length === 1 ? '' : 's'}
                  {l.couponCode ? ` · Cupón ${l.couponCode}` : ''}
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#DEC0CA]/35">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void copyCampaignUrl(l.slug, 'tiktok')}
                    className="px-2.5 py-1.5 rounded-lg bg-[#F7ECEF] hover:bg-[#EFE0E5] text-[11px] font-semibold text-[#592B40] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Copy className="w-3 h-3 text-[#A84B68]" />
                    <span>Copiar link TikTok</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void copyCampaignUrl(l.slug, 'instagram')}
                    className="px-2.5 py-1.5 rounded-lg bg-[#F7ECEF] hover:bg-[#EFE0E5] text-[11px] font-semibold text-[#592B40] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Copy className="w-3 h-3 text-[#A84B68]" />
                    <span>Link Instagram</span>
                  </button>
                  <a
                    href={`/promo/${l.slug}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="p-1.5 rounded-lg text-[#7A4E63] hover:text-[#A84B68] hover:bg-[#F7ECEF]"
                    title="Vista previa"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => openEdit(l)}
                    className="p-1.5 rounded-lg text-[#7A4E63] hover:text-[#A84B68] hover:bg-[#F7ECEF] cursor-pointer"
                    title="Editar"
                  >
                    <Edit2 className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDelete(l.slug)}
                    className="p-1.5 rounded-lg text-[#7A4E63] hover:text-[#A6203F] hover:bg-[#FDF0F3] cursor-pointer"
                    title="Eliminar"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-[#592B40]/45 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[#FFFDFB] border border-[#DEC0CA]/60 rounded-3xl shadow-2xl w-full max-w-lg max-h-[90dvh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-[#DEC0CA]/40 flex items-center justify-between">
              <h4 className="text-base font-serif-brand font-semibold text-[#592B40]">
                {editingSlug ? `Editar /promo/${editingSlug}` : 'Nueva landing promocional'}
              </h4>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="p-1.5 rounded-full text-[#7A4E63] hover:bg-[#F7ECEF] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSave(e)} className="p-5 overflow-y-auto space-y-3.5 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-[#592B40] mb-1">Título *</label>
                  <input
                    type="text"
                    required
                    maxLength={120}
                    value={title}
                    onChange={(e) => {
                      setTitle(e.target.value);
                      if (!editingSlug) setSlug(toSlug(e.target.value).slice(0, 80));
                    }}
                    placeholder="Combo Glow Viral"
                    className="w-full px-3 py-2 rounded-xl border border-[#DEC0CA]/65 bg-[#FFFDFB] text-[#592B40]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#592B40] mb-1">Slug URL *</label>
                  <input
                    type="text"
                    required
                    disabled={Boolean(editingSlug)}
                    value={slug}
                    onChange={(e) => setSlug(toSlug(e.target.value).slice(0, 80))}
                    placeholder="combo-glow-viral"
                    className="w-full px-3 py-2 rounded-xl border border-[#DEC0CA]/65 bg-[#FFFDFB] text-[#592B40] font-mono disabled:opacity-60"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-[#592B40] mb-1">Subtítulo (opcional)</label>
                <input
                  type="text"
                  maxLength={300}
                  value={subtitle}
                  onChange={(e) => setSubtitle(e.target.value)}
                  placeholder="Los favoritos virales de TikTok con entrega hoy mismo."
                  className="w-full px-3 py-2 rounded-xl border border-[#DEC0CA]/65 bg-[#FFFDFB] text-[#592B40]"
                />
              </div>

              <div>
                <label className="block font-semibold text-[#592B40] mb-1">URL imagen hero (HTTPS) *</label>
                <input
                  type="url"
                  required
                  value={heroImageUrl}
                  onChange={(e) => setHeroImageUrl(e.target.value)}
                  placeholder="https://res.cloudinary.com/..."
                  className="w-full px-3 py-2 rounded-xl border border-[#DEC0CA]/65 bg-[#FFFDFB] text-[#592B40]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-[#592B40] mb-1">Cupón (opcional)</label>
                  <input
                    type="text"
                    list="admin-coupons-list"
                    value={couponCode}
                    onChange={(e) => setCouponCode(e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, ''))}
                    placeholder="DULZA10"
                    className="w-full px-3 py-2 rounded-xl border border-[#DEC0CA]/65 bg-[#FFFDFB] text-[#592B40] font-mono uppercase"
                  />
                  <datalist id="admin-coupons-list">
                    {availableCoupons.map((c) => (
                      <option key={c} value={c} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className="block font-semibold text-[#592B40] mb-1">Texto botón CTA *</label>
                  <input
                    type="text"
                    required
                    maxLength={40}
                    value={ctaText}
                    onChange={(e) => setCtaText(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-[#DEC0CA]/65 bg-[#FFFDFB] text-[#592B40]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#592B40] mb-1">Insignia (opcional)</label>
                  <input
                    type="text"
                    maxLength={40}
                    value={badgeText}
                    onChange={(e) => setBadgeText(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-[#DEC0CA]/65 bg-[#FFFDFB] text-[#592B40]"
                  />
                </div>
              </div>

              {/* Searchable Product Picker */}
              <div className="space-y-2">
                <label className="block font-semibold text-[#592B40]">
                  Productos del combo ({productIds.length}/12) *
                </label>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-[#7A4E63] absolute left-3 top-2.5" />
                  <input
                    type="text"
                    value={productSearch}
                    onChange={(e) => setProductSearch(e.target.value)}
                    placeholder="Buscar productos para agregar..."
                    className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-[#DEC0CA]/65 bg-[#FFFDFB] text-[#592B40]"
                  />
                </div>
                <div className="max-h-40 overflow-y-auto border border-[#DEC0CA]/55 rounded-xl divide-y divide-[#DEC0CA]/30 bg-[#FBF5F7]/50">
                  {filteredProducts.map((p) => {
                    const selected = productIds.includes(p.id);
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => toggleProduct(p.id)}
                        className="w-full px-3 py-2 flex items-center justify-between gap-2 text-left hover:bg-[#F7ECEF] cursor-pointer"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          {selected ? (
                            <CheckSquare className="w-4 h-4 text-[#A84B68] shrink-0" />
                          ) : (
                            <Square className="w-4 h-4 text-[#7A4E63]/60 shrink-0" />
                          )}
                          <span className="truncate font-medium text-[#592B40]">{p.name}</span>
                        </div>
                        <span className="tabular-nums text-[#7A4E63] shrink-0">{formatCOP(p.price)}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-[#592B40] mb-1">Inicio (opcional)</label>
                  <input
                    type="datetime-local"
                    value={startsAt}
                    onChange={(e) => setStartsAt(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-[#DEC0CA]/65 bg-[#FFFDFB] text-[#592B40]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#592B40] mb-1">Expiración (opcional)</label>
                  <input
                    type="datetime-local"
                    value={expiresAt}
                    onChange={(e) => setExpiresAt(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-[#DEC0CA]/65 bg-[#FFFDFB] text-[#592B40]"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={active}
                  onChange={(e) => setActive(e.target.checked)}
                  className="accent-[#A84B68]"
                />
                <span className="font-semibold text-[#592B40]">Landing activa</span>
              </label>

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-[#DEC0CA]/65 text-[#592B40] font-semibold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="btn-dulzara-primary px-5 py-2 rounded-xl font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Guardar landing</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
