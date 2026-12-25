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
  Pause,
  Play,
  Image as ImageIcon,
  Truck,
} from 'lucide-react';
import type { Product, PromoLanding } from '../types/store';
import { getFirestoreSdk } from '../services/lazyFirestore';
import { formatCOP, matchesSearchQuery } from '../utils/formatters';
import { isCatalogProductAvailable } from '../utils/availability';
import { CANONICAL_ORIGIN, toSlug } from '../utils/seo';

interface AdminLandingsTabProps {
  products: Product[];
  freeShippingThreshold?: number;
  refreshNonce?: number;
  onShowFeedback?: (message: string, variant?: 'success' | 'error') => void;
}

const SLUG_REGEX = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const CODE_REGEX = /^[A-Z0-9-]{3,32}$/;

type LandingVisualStatus = {
  label: 'Activa' | 'Programada' | 'Vencida' | 'Pausada';
  className: string;
};

function getLandingStatus(l: PromoLanding): LandingVisualStatus {
  if (!l.active) {
    return {
      label: 'Pausada',
      className: 'bg-[#F7ECEF] text-[#7A4E63] border-[#DEC0CA]/60',
    };
  }
  const now = Date.now();
  if (l.startsAt && Number.isFinite(Date.parse(l.startsAt)) && Date.parse(l.startsAt) > now) {
    return {
      label: 'Programada',
      className: 'bg-amber-50 text-amber-800 border-amber-200',
    };
  }
  if (l.expiresAt && Number.isFinite(Date.parse(l.expiresAt)) && Date.parse(l.expiresAt) < now) {
    return {
      label: 'Vencida',
      className: 'bg-[#FDF0F3] text-[#A6203F] border-[#A6203F]/30',
    };
  }
  return {
    label: 'Activa',
    className: 'bg-[#E8F3EC] text-[#215B44] border-[#215B44]/30',
  };
}

function toDatetimeLocal(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export const AdminLandingsTab: React.FC<AdminLandingsTabProps> = ({
  products,
  freeShippingThreshold = 90000,
  refreshNonce = 0,
  onShowFeedback,
}) => {
  const [landings, setLandings] = useState<PromoLanding[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [togglingSlug, setTogglingSlug] = useState<string | null>(null);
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
  const [badgeText, setBadgeText] = useState('Oferta especial');
  const [active, setActive] = useState(true);
  const [startsAt, setStartsAt] = useState('');
  const [expiresAt, setExpiresAt] = useState('');

  const productsById = useMemo(
    () => new Map(products.map((p) => [p.id, p])),
    [products]
  );

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const { db, collection, getDocs } = await getFirestoreSdk();
      const landingsSnap = await getDocs(collection(db, 'landings'));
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
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudieron cargar las páginas de oferta.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, []);

  useEffect(() => {
    if (refreshNonce > 0) {
      void loadData();
    }
  }, [refreshNonce]);

  const filteredProducts = useMemo(() => {
    const matches = !productSearch.trim()
      ? products
      : products.filter((p) => matchesSearchQuery(`${p.name} ${p.category}`, productSearch));
    return matches.slice(0, 200);
  }, [products, productSearch]);

  const selectedProducts = useMemo(
    () => productIds.map((id) => productsById.get(id)).filter((p): p is Product => Boolean(p)),
    [productIds, productsById]
  );

  const selectedComboTotal = useMemo(
    () => selectedProducts.reduce((sum, p) => sum + p.price, 0),
    [selectedProducts]
  );

  const firstHttpsProductImage = useMemo(() => {
    const found = selectedProducts.find((p) => /^https:\/\/.+/.test(String(p.imageUrl || '').trim()));
    return found ? found.imageUrl.trim() : '';
  }, [selectedProducts]);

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
    setBadgeText('Oferta especial');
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

  const handleToggleActive = async (target: PromoLanding) => {
    if (togglingSlug) return;
    setTogglingSlug(target.slug);
    try {
      const { db, doc, setDoc } = await getFirestoreSdk();
      const updated: PromoLanding = {
        ...target,
        active: !target.active,
        updatedAt: new Date().toISOString(),
      };
      await setDoc(doc(db, 'landings', target.slug), updated);
      setLandings((prev) => prev.map((l) => (l.slug === target.slug ? updated : l)));
      onShowFeedback?.(
        updated.active
          ? `Landing /promo/${target.slug} activada.`
          : `Landing /promo/${target.slug} pausada.`
      );
    } catch (err) {
      onShowFeedback?.(
        err instanceof Error ? err.message : 'No se pudo cambiar el estado de la landing.',
        'error'
      );
    } finally {
      setTogglingSlug(null);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanSlug = toSlug(slug || title).slice(0, 80);
    if (!SLUG_REGEX.test(cleanSlug)) {
      onShowFeedback?.('Slug inválido: usa solo minúsculas, números y guiones.', 'error');
      return;
    }
    if (!title.trim()) {
      onShowFeedback?.('Ingresa un título para la oferta.', 'error');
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
    const cleanCode = couponCode.trim().toUpperCase();
    if (cleanCode && !CODE_REGEX.test(cleanCode)) {
      onShowFeedback?.('Código inválido (3-32 caracteres A-Z, 0-9, guiones).', 'error');
      return;
    }

    const nowIso = new Date().toISOString();
    const payload: PromoLanding = {
      slug: cleanSlug,
      title: title.trim().slice(0, 120),
      ...(subtitle.trim() ? { subtitle: subtitle.trim().slice(0, 300) } : {}),
      heroImageUrl: cleanImg,
      productIds,
      ...(cleanCode ? { couponCode: cleanCode } : {}),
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
      onShowFeedback?.(`Página /promo/${cleanSlug} guardada.`);
    } catch (err) {
      onShowFeedback?.(
        err instanceof Error ? err.message : 'No se pudo guardar la página.',
        'error'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (targetSlug: string) => {
    if (!window.confirm(`¿Eliminar la página /promo/${targetSlug}?`)) return;
    try {
      const { db, doc, deleteDoc } = await getFirestoreSdk();
      await deleteDoc(doc(db, 'landings', targetSlug));
      setLandings((prev) => prev.filter((l) => l.slug !== targetSlug));
      onShowFeedback?.(`Página /promo/${targetSlug} eliminada.`);
    } catch (err) {
      onShowFeedback?.(
        err instanceof Error ? err.message : 'No se pudo eliminar la página.',
        'error'
      );
    }
  };

  const copyLink = async (
    targetSlug: string,
    channel?: { source: string; medium: string; label: string }
  ) => {
    const base = `${CANONICAL_ORIGIN}/promo/${targetSlug}`;
    const url = channel
      ? `${base}?utm_source=${encodeURIComponent(channel.source)}&utm_medium=${encodeURIComponent(
          channel.medium
        )}&utm_campaign=${encodeURIComponent(targetSlug)}`
      : base;
    try {
      await navigator.clipboard.writeText(url);
      onShowFeedback?.(
        channel ? `Enlace para ${channel.label} copiado.` : `Enlace /promo/${targetSlug} copiado.`
      );
    } catch {
      onShowFeedback?.(url);
    }
  };

  return (
    <div className="space-y-4">
      <div className="bg-[#FFFDFB] border border-[#DEC0CA]/55 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-serif-brand font-semibold text-[#592B40]">
            Páginas de ofertas y combos (/promo)
          </h3>
          <p className="text-xs text-[#7A4E63]">
            Crea enlaces rápidos <code>/promo/:slug</code> para combos, ofertas flash, estados de WhatsApp, link en bio o cualquier campaña (0 lecturas cuando no se usan).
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
            <span>Nueva oferta</span>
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
          <span>Cargando páginas de oferta...</span>
        </div>
      ) : landings.length === 0 ? (
        <div className="bg-[#FFFDFB] border border-[#DEC0CA]/55 rounded-2xl p-8 text-center space-y-2">
          <Sparkles className="w-7 h-7 text-[#A84B68] mx-auto" />
          <p className="text-sm font-semibold text-[#592B40]">No tienes páginas de oferta aún</p>
          <p className="text-xs text-[#7A4E63] max-w-md mx-auto">
            Crea combos y ofertas rápidas con compra en 1 toque para compartir por WhatsApp, link en bio o redes sociales.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {landings.map((l) => {
            const statusBadge = getLandingStatus(l);
            const comboTotal = l.productIds.reduce(
              (sum, id) => sum + (productsById.get(id)?.price || 0),
              0
            );
            const isToggling = togglingSlug === l.slug;
            return (
              <div
                key={l.slug}
                className="bg-[#FFFDFB] border border-[#DEC0CA]/55 rounded-2xl p-4 flex flex-col justify-between gap-3"
              >
                <div className="flex items-start gap-3">
                  <div className="w-14 h-14 rounded-xl overflow-hidden bg-[#FBF5F7] border border-[#DEC0CA]/45 shrink-0 flex items-center justify-center">
                    {l.heroImageUrl ? (
                      <img
                        src={l.heroImageUrl}
                        alt={l.title}
                        loading="lazy"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <ImageIcon className="w-5 h-5 text-[#A84B68]/50" />
                    )}
                  </div>
                  <div className="flex-1 min-w-0 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px] font-semibold text-[#A84B68] truncate">
                        /promo/{l.slug}
                      </span>
                      <span
                        className={`text-[10.5px] font-semibold px-2.5 py-0.5 rounded-full border shrink-0 ${statusBadge.className}`}
                      >
                        {statusBadge.label}
                      </span>
                    </div>
                    <h4 className="text-sm font-serif-brand font-semibold text-[#592B40] truncate">
                      {l.title}
                    </h4>
                    <p className="text-[11px] text-[#7A4E63] tabular-nums">
                      {l.productIds.length} producto{l.productIds.length === 1 ? '' : 's'}
                      {comboTotal > 0 ? ` · ${formatCOP(comboTotal)}` : ''}
                      {l.couponCode ? ` · Código ${l.couponCode}` : ''}
                    </p>
                  </div>
                </div>

                <div className="space-y-2 pt-2 border-t border-[#DEC0CA]/35">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void copyLink(l.slug)}
                        className="px-2.5 py-1.5 rounded-lg bg-[#F7ECEF] hover:bg-[#EFE0E5] text-[11px] font-semibold text-[#592B40] inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Copy className="w-3 h-3 text-[#A84B68]" />
                        <span>Copiar enlace</span>
                      </button>
                      <a
                        href={`/promo/${l.slug}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={`Abrir vista previa de /promo/${l.slug}`}
                        className="p-1.5 rounded-lg text-[#7A4E63] hover:text-[#A84B68] hover:bg-[#F7ECEF]"
                        title="Abrir vista previa"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={isToggling}
                        onClick={() => void handleToggleActive(l)}
                        aria-label={l.active ? `Pausar /promo/${l.slug}` : `Activar /promo/${l.slug}`}
                        title={l.active ? 'Pausar oferta' : 'Activar oferta'}
                        className="p-1.5 rounded-lg text-[#7A4E63] hover:text-[#A84B68] hover:bg-[#F7ECEF] cursor-pointer disabled:opacity-50"
                      >
                        {isToggling ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : l.active ? (
                          <Pause className="w-4 h-4" />
                        ) : (
                          <Play className="w-4 h-4" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => openEdit(l)}
                        aria-label={`Editar /promo/${l.slug}`}
                        className="p-1.5 rounded-lg text-[#7A4E63] hover:text-[#A84B68] hover:bg-[#F7ECEF] cursor-pointer"
                        title="Editar"
                      >
                        <Edit2 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDelete(l.slug)}
                        aria-label={`Eliminar /promo/${l.slug}`}
                        className="p-1.5 rounded-lg text-[#7A4E63] hover:text-[#A6203F] hover:bg-[#FDF0F3] cursor-pointer"
                        title="Eliminar"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* Optional UTM channel shortcuts */}
                  <div className="flex flex-wrap items-center gap-1 text-[10.5px] text-[#7A4E63]">
                    <span className="mr-0.5">Con UTM:</span>
                    {[
                      { source: 'whatsapp', medium: 'whatsapp', label: 'WhatsApp' },
                      { source: 'bio', medium: 'bio', label: 'Bio' },
                      { source: 'instagram', medium: 'social', label: 'Instagram' },
                      { source: 'tiktok', medium: 'social', label: 'TikTok' },
                    ].map((ch) => (
                      <button
                        key={ch.source}
                        type="button"
                        onClick={() => void copyLink(l.slug, ch)}
                        className="px-2 py-0.5 rounded-md border border-[#DEC0CA]/60 bg-[#FFFDFB] hover:bg-[#F7ECEF] text-[#592B40] font-medium cursor-pointer"
                      >
                        {ch.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create / Edit Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-[#592B40]/45 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[#FFFDFB] border border-[#DEC0CA]/60 rounded-3xl shadow-2xl w-full max-w-xl max-h-[90dvh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-[#DEC0CA]/40 flex items-center justify-between">
              <h4 className="text-base font-serif-brand font-semibold text-[#592B40]">
                {editingSlug ? `Editar /promo/${editingSlug}` : 'Nueva página de oferta / combo'}
              </h4>
              <button
                type="button"
                aria-label="Cerrar editor"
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
                    placeholder="Combo Glow Dulzara"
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
                    placeholder="combo-glow-dulzara"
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
                  placeholder="Combo elegido con amor y entrega rápida en Barranquilla y Soledad."
                  className="w-full px-3 py-2 rounded-xl border border-[#DEC0CA]/65 bg-[#FFFDFB] text-[#592B40]"
                />
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="block font-semibold text-[#592B40]">
                    Imagen principal (HTTPS) *
                  </label>
                  {firstHttpsProductImage && (
                    <button
                      type="button"
                      onClick={() => setHeroImageUrl(firstHttpsProductImage)}
                      className="text-[11px] font-semibold text-[#A84B68] hover:underline cursor-pointer"
                    >
                      Usar foto del primer producto
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-2.5">
                  <input
                    type="url"
                    required
                    value={heroImageUrl}
                    onChange={(e) => setHeroImageUrl(e.target.value)}
                    placeholder="https://res.cloudinary.com/..."
                    className="min-w-0 flex-1 px-3 py-2 rounded-xl border border-[#DEC0CA]/65 bg-[#FFFDFB] text-[#592B40]"
                  />
                  {/^https:\/\/.+/.test(heroImageUrl.trim()) && (
                    <div className="w-12 h-12 rounded-xl overflow-hidden border border-[#DEC0CA]/60 bg-[#FBF5F7] shrink-0">
                      <img
                        src={heroImageUrl.trim()}
                        alt="Vista previa hero"
                        className="w-full h-full object-cover"
                      />
                    </div>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-[#592B40] mb-1">
                    Código Club o ref. (opcional)
                  </label>
                  <input
                    type="text"
                    value={couponCode}
                    onChange={(e) =>
                      setCouponCode(e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, ''))
                    }
                    placeholder="Ej: PROMO-GLOW"
                    className="w-full px-3 py-2 rounded-xl border border-[#DEC0CA]/65 bg-[#FFFDFB] text-[#592B40] font-mono uppercase"
                  />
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
                    placeholder="Oferta especial"
                    className="w-full px-3 py-2 rounded-xl border border-[#DEC0CA]/65 bg-[#FFFDFB] text-[#592B40]"
                  />
                </div>
              </div>
              <p className="text-[10.5px] text-[#7A4E63] -mt-1.5">
                Si incluyes un código opcional, se adjunta automáticamente al pedido de WhatsApp para validarlo al confirmar (sin quemarlo antes).
              </p>

              {/* Searchable Product Picker + Live Combo Summary */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="block font-semibold text-[#592B40]">
                    Productos del combo ({productIds.length}/12) *
                  </label>
                  {selectedComboTotal > 0 && (
                    <span className="text-[11px] font-semibold text-[#A84B68] tabular-nums">
                      Total: {formatCOP(selectedComboTotal)} · ~{Math.floor(selectedComboTotal / 1000)} Dulzipuntos
                    </span>
                  )}
                </div>

                {selectedProducts.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {selectedProducts.map((p) => (
                      <span
                        key={p.id}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-[#F7ECEF] border border-[#DEC0CA]/65 text-[11px] font-medium text-[#592B40]"
                      >
                        <span className="max-w-[160px] truncate">{p.name}</span>
                        <button
                          type="button"
                          onClick={() => toggleProduct(p.id)}
                          aria-label={`Quitar ${p.name}`}
                          className="text-[#7A4E63] hover:text-[#A6203F] cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}

                {selectedComboTotal > 0 && (
                  <div className="px-3 py-1.5 rounded-xl bg-[#FBF5F7] border border-[#DEC0CA]/50 text-[11px] text-[#592B40] flex items-center gap-1.5">
                    <Truck className="w-3.5 h-3.5 text-[#A84B68] shrink-0" />
                    {selectedComboTotal >= freeShippingThreshold ? (
                      <span className="text-[#215B44] font-semibold">
                        Califica para envío gratis (supera {formatCOP(freeShippingThreshold)}).
                      </span>
                    ) : (
                      <span>
                        Faltan {formatCOP(freeShippingThreshold - selectedComboTotal)} para envío gratis.
                      </span>
                    )}
                  </div>
                )}

                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-[#7A4E63] absolute left-3 top-2.5" />
                  <input
                    type="text"
                    value={productSearch}
                    onChange={(e) => setProductSearch(e.target.value)}
                    placeholder="Buscar entre todos los productos por nombre o categoría..."
                    className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-[#DEC0CA]/65 bg-[#FFFDFB] text-[#592B40]"
                  />
                </div>
                <div className="max-h-48 overflow-y-auto border border-[#DEC0CA]/55 rounded-xl divide-y divide-[#DEC0CA]/30 bg-[#FBF5F7]/50">
                  {filteredProducts.map((p) => {
                    const selected = productIds.includes(p.id);
                    const avail = isCatalogProductAvailable(p);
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
                          {p.imageUrl ? (
                            <img
                              src={p.imageUrl}
                              alt=""
                              loading="lazy"
                              className="w-7 h-7 rounded-md object-cover border border-[#DEC0CA]/40 shrink-0"
                            />
                          ) : null}
                          <div className="min-w-0">
                            <span className="truncate font-medium text-[#592B40] block">
                              {p.name}
                            </span>
                            <span
                              className={`text-[10px] ${
                                avail ? 'text-[#215B44]' : 'text-[#A6203F]'
                              }`}
                            >
                              {avail ? 'Disponible' : 'Agotado'}
                            </span>
                          </div>
                        </div>
                        <span className="tabular-nums text-[#7A4E63] shrink-0">
                          {formatCOP(p.price)}
                        </span>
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
                <span className="font-semibold text-[#592B40]">Oferta activa</span>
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
                  <span>Guardar oferta</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
