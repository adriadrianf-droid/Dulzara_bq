import React, { useEffect, useState } from 'react';
import {
  Plus,
  Edit2,
  Trash2,
  Tag,
  Loader2,
  X,
  RefreshCw,
  CheckCircle,
  PauseCircle,
} from 'lucide-react';
import type { Coupon, CouponType } from '../types/store';
import { getFirestoreSdk } from '../services/lazyFirestore';
import { formatCOP } from '../utils/formatters';

interface AdminCouponsTabProps {
  onShowFeedback?: (message: string, variant?: 'success' | 'error') => void;
  externalCreateTrigger?: number;
}

const CODE_REGEX = /^[A-Z0-9-]{3,32}$/;

function getCouponBadge(coupon: Coupon): { label: string; className: string } {
  const now = Date.now();
  if (coupon.expiresAt && Number.isFinite(Date.parse(coupon.expiresAt)) && now > Date.parse(coupon.expiresAt)) {
    return { label: 'Vencido', className: 'bg-[#FDF0F3] text-[#A6203F] border-[#A6203F]/30' };
  }
  if (typeof coupon.maxUses === 'number' && coupon.usedCount >= coupon.maxUses) {
    return { label: 'Agotado', className: 'bg-[#FFF6E5] text-[#6B4408] border-[#C88A2E]/35' };
  }
  if (!coupon.active) {
    return { label: 'Inactivo', className: 'bg-[#F7ECEF] text-[#7A4E63] border-[#DEC0CA]/60' };
  }
  if (coupon.startsAt && Number.isFinite(Date.parse(coupon.startsAt)) && now < Date.parse(coupon.startsAt)) {
    return { label: 'Programado', className: 'bg-[#EEF4FF] text-[#2850A7] border-[#2850A7]/25' };
  }
  return { label: 'Activo', className: 'bg-[#E8F3EC] text-[#215B44] border-[#215B44]/30' };
}

function toDatetimeLocal(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export const AdminCouponsTab: React.FC<AdminCouponsTabProps> = ({
  onShowFeedback,
  externalCreateTrigger = 0,
}) => {
  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingCode, setEditingCode] = useState<string | null>(null);
  const [editingCreatedAt, setEditingCreatedAt] = useState<string | null>(null);
  const [editingUsedCount, setEditingUsedCount] = useState<number>(0);

  const [code, setCode] = useState('');
  const [type, setType] = useState<CouponType>('percent');
  const [value, setValue] = useState('10');
  const [minSubtotal, setMinSubtotal] = useState('0');
  const [maxUses, setMaxUses] = useState('');
  const [startsAt, setStartsAt] = useState('');
  const [expiresAt, setExpiresAt] = useState('');
  const [active, setActive] = useState(true);
  const [description, setDescription] = useState('');

  const loadCoupons = async () => {
    setLoading(true);
    setError(null);
    try {
      const { db, collection, getDocs } = await getFirestoreSdk();
      const snap = await getDocs(collection(db, 'coupons'));
      const list: Coupon[] = snap.docs
        .map((d) => {
          const data = d.data() as Partial<Coupon>;
          return {
            code: String(data.code || d.id).toUpperCase(),
            type: (data.type || 'percent') as CouponType,
            value: Number(data.value || 0),
            minSubtotal: Number(data.minSubtotal || 0),
            ...(typeof data.maxUses === 'number' ? { maxUses: data.maxUses } : {}),
            usedCount: Number(data.usedCount || 0),
            ...(data.startsAt ? { startsAt: String(data.startsAt) } : {}),
            ...(data.expiresAt ? { expiresAt: String(data.expiresAt) } : {}),
            active: Boolean(data.active),
            ...(data.description ? { description: String(data.description) } : {}),
            createdAt: String(data.createdAt || ''),
            updatedAt: String(data.updatedAt || ''),
          };
        })
        .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
      setCoupons(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudieron cargar los cupones.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadCoupons();
  }, []);

  const openCreate = () => {
    setEditingCode(null);
    setEditingCreatedAt(null);
    setEditingUsedCount(0);
    setCode('');
    setType('percent');
    setValue('10');
    setMinSubtotal('0');
    setMaxUses('');
    setStartsAt('');
    setExpiresAt('');
    setActive(true);
    setDescription('');
    setIsModalOpen(true);
  };

  useEffect(() => {
    if (externalCreateTrigger > 0) {
      openCreate();
    }
  }, [externalCreateTrigger]);

  const openEdit = (cp: Coupon) => {
    setEditingCode(cp.code);
    setEditingCreatedAt(cp.createdAt || new Date().toISOString());
    setEditingUsedCount(cp.usedCount || 0);
    setCode(cp.code);
    setType(cp.type);
    setValue(String(cp.value));
    setMinSubtotal(String(cp.minSubtotal || 0));
    setMaxUses(cp.maxUses !== undefined ? String(cp.maxUses) : '');
    setStartsAt(toDatetimeLocal(cp.startsAt));
    setExpiresAt(toDatetimeLocal(cp.expiresAt));
    setActive(cp.active);
    setDescription(cp.description || '');
    setIsModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const normCode = code.trim().toUpperCase();
    if (!CODE_REGEX.test(normCode)) {
      onShowFeedback?.('Código inválido: usa 3 a 32 caracteres (A-Z, 0-9 o guiones).', 'error');
      return;
    }

    const numValue = type === 'free_shipping' ? 0 : Math.round(Number(value) || 0);
    if (type === 'percent' && (numValue < 1 || numValue > 90)) {
      onShowFeedback?.('El porcentaje debe estar entre 1% y 90%.', 'error');
      return;
    }
    if (type === 'fixed' && (numValue < 1 || numValue > 10000000)) {
      onShowFeedback?.('El monto fijo debe estar entre $1 y $10.000.000 COP.', 'error');
      return;
    }

    const numMinSubtotal = Math.max(0, Math.round(Number(minSubtotal) || 0));
    const parsedMaxUses = maxUses.trim() ? Math.floor(Number(maxUses)) : undefined;
    if (parsedMaxUses !== undefined && (!Number.isInteger(parsedMaxUses) || parsedMaxUses < 1)) {
      onShowFeedback?.('El límite de usos debe ser un número entero mayor a 0.', 'error');
      return;
    }

    const nowIso = new Date().toISOString();
    const payload: Coupon = {
      code: normCode,
      type,
      value: numValue,
      minSubtotal: numMinSubtotal,
      ...(parsedMaxUses !== undefined ? { maxUses: parsedMaxUses } : {}),
      usedCount: editingCode ? editingUsedCount : 0,
      ...(startsAt ? { startsAt: new Date(startsAt).toISOString() } : {}),
      ...(expiresAt ? { expiresAt: new Date(expiresAt).toISOString() } : {}),
      active,
      ...(description.trim() ? { description: description.trim().slice(0, 200) } : {}),
      createdAt: editingCreatedAt || nowIso,
      updatedAt: nowIso,
    };

    setSaving(true);
    try {
      const { db, doc, setDoc } = await getFirestoreSdk();
      await setDoc(doc(db, 'coupons', normCode), payload);
      setIsModalOpen(false);
      await loadCoupons();
      onShowFeedback?.(
        editingCode ? `Cupón ${normCode} actualizado.` : `Cupón ${normCode} creado correctamente.`
      );
    } catch (err) {
      onShowFeedback?.(
        err instanceof Error ? err.message : 'No se pudo guardar el cupón en Firestore.',
        'error'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (cp: Coupon) => {
    try {
      const { db, doc, setDoc } = await getFirestoreSdk();
      const updated: Coupon = {
        ...cp,
        active: !cp.active,
        updatedAt: new Date().toISOString(),
      };
      await setDoc(doc(db, 'coupons', cp.code), updated);
      setCoupons((prev) => prev.map((item) => (item.code === cp.code ? updated : item)));
      onShowFeedback?.(`Cupón ${cp.code} ${updated.active ? 'activado' : 'pausado'}.`);
    } catch (err) {
      onShowFeedback?.(
        err instanceof Error ? err.message : 'No se pudo actualizar el estado del cupón.',
        'error'
      );
    }
  };

  const handleDelete = async (couponCode: string) => {
    if (!window.confirm(`¿Eliminar el cupón ${couponCode}? Esta acción no se puede deshacer.`)) {
      return;
    }
    try {
      const { db, doc, deleteDoc } = await getFirestoreSdk();
      await deleteDoc(doc(db, 'coupons', couponCode));
      setCoupons((prev) => prev.filter((c) => c.code !== couponCode));
      onShowFeedback?.(`Cupón ${couponCode} eliminado.`);
    } catch (err) {
      onShowFeedback?.(
        err instanceof Error ? err.message : 'No se pudo eliminar el cupón.',
        'error'
      );
    }
  };

  return (
    <div className="space-y-4">
      <div className="bg-[#FFFDFB] border border-[#DEC0CA]/55 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-serif-brand font-semibold text-[#592B40]">
            Cupones temporales y promociones
          </h3>
          <p className="text-xs text-[#7A4E63]">
            Validados en el servidor con límite de usos, fechas y monto mínimo.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadCoupons()}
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
            <span>Nuevo cupón</span>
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
          <span>Cargando cupones...</span>
        </div>
      ) : coupons.length === 0 ? (
        <div className="bg-[#FFFDFB] border border-[#DEC0CA]/55 rounded-2xl p-8 text-center space-y-2">
          <Tag className="w-7 h-7 text-[#A84B68] mx-auto" />
          <p className="text-sm font-semibold text-[#592B40]">Aún no tienes cupones creados</p>
          <p className="text-xs text-[#7A4E63]">
            Crea códigos de porcentaje, monto fijo o envío gratis para campañas en TikTok e Instagram.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {coupons.map((cp) => {
            const badge = getCouponBadge(cp);
            const benefitLabel =
              cp.type === 'percent'
                ? `${cp.value}% de descuento`
                : cp.type === 'fixed'
                ? `${formatCOP(cp.value)} de descuento`
                : 'Envío gratis';
            return (
              <div
                key={cp.code}
                className="bg-[#FFFDFB] border border-[#DEC0CA]/55 rounded-2xl p-4 flex flex-col justify-between gap-3"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-sm font-bold text-[#592B40] bg-[#F7ECEF] px-2.5 py-0.5 rounded-lg border border-[#DEC0CA]/55">
                      {cp.code}
                    </span>
                    <span className={`text-[10.5px] font-semibold px-2.5 py-0.5 rounded-full border ${badge.className}`}>
                      {badge.label}
                    </span>
                  </div>
                  <p className="text-xs font-semibold text-[#A84B68]">{benefitLabel}</p>
                  {cp.description && <p className="text-xs text-[#7A4E63]">{cp.description}</p>}
                  <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-[#7A4E63] pt-1">
                    <span>
                      Usos: <strong className="text-[#592B40] tabular-nums">{cp.usedCount}</strong> /{' '}
                      {cp.maxUses ?? '∞'}
                    </span>
                    <span>
                      Mínimo: <strong className="text-[#592B40]">{formatCOP(cp.minSubtotal)}</strong>
                    </span>
                    {cp.expiresAt && (
                      <span>Vence: {new Date(cp.expiresAt).toLocaleDateString('es-CO')}</span>
                    )}
                  </div>
                </div>

                <div className="flex items-center justify-end gap-1.5 pt-2 border-t border-[#DEC0CA]/35">
                  <button
                    type="button"
                    onClick={() => void handleToggleActive(cp)}
                    className="px-2.5 py-1.5 rounded-lg text-xs font-medium text-[#592B40] hover:bg-[#F7ECEF] inline-flex items-center gap-1 cursor-pointer"
                  >
                    {cp.active ? (
                      <>
                        <PauseCircle className="w-3.5 h-3.5 text-[#C88A2E]" />
                        <span>Pausar</span>
                      </>
                    ) : (
                      <>
                        <CheckCircle className="w-3.5 h-3.5 text-[#215B44]" />
                        <span>Activar</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => openEdit(cp)}
                    className="p-1.5 rounded-lg text-[#7A4E63] hover:text-[#A84B68] hover:bg-[#F7ECEF] cursor-pointer"
                    title="Editar cupón"
                  >
                    <Edit2 className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDelete(cp.code)}
                    className="p-1.5 rounded-lg text-[#7A4E63] hover:text-[#A6203F] hover:bg-[#FDF0F3] cursor-pointer"
                    title="Eliminar cupón"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create/Edit Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-[#592B40]/45 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[#FFFDFB] border border-[#DEC0CA]/60 rounded-3xl shadow-2xl w-full max-w-md max-h-[90dvh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-[#DEC0CA]/40 flex items-center justify-between">
              <h4 className="text-base font-serif-brand font-semibold text-[#592B40]">
                {editingCode ? `Editar cupón ${editingCode}` : 'Crear nuevo cupón'}
              </h4>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="p-1.5 rounded-full text-[#7A4E63] hover:bg-[#F7ECEF] cursor-pointer"
                aria-label="Cerrar"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSave(e)} className="p-5 overflow-y-auto space-y-3.5 text-xs">
              <div>
                <label className="block font-semibold text-[#592B40] mb-1">Código *</label>
                <input
                  type="text"
                  required
                  disabled={Boolean(editingCode)}
                  value={code}
                  onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, ''))}
                  placeholder="Ej: DULZA10"
                  className="w-full px-3 py-2 rounded-xl border border-[#DEC0CA]/65 bg-[#FFFDFB] text-[#592B40] font-mono uppercase disabled:opacity-60"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-[#592B40] mb-1">Tipo *</label>
                  <select
                    value={type}
                    onChange={(e) => {
                      const next = e.target.value as CouponType;
                      setType(next);
                      if (next === 'free_shipping') setValue('0');
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-[#DEC0CA]/65 bg-[#FFFDFB] text-[#592B40]"
                  >
                    <option value="percent">Porcentaje (%)</option>
                    <option value="fixed">Monto fijo (COP)</option>
                    <option value="free_shipping">Envío gratis</option>
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-[#592B40] mb-1">
                    {type === 'percent' ? 'Porcentaje (1-90)' : type === 'fixed' ? 'Valor COP' : 'Valor'}
                  </label>
                  <input
                    type="number"
                    disabled={type === 'free_shipping'}
                    value={type === 'free_shipping' ? '0' : value}
                    onChange={(e) => setValue(e.target.value)}
                    min={type === 'free_shipping' ? 0 : 1}
                    max={type === 'percent' ? 90 : 10000000}
                    className="w-full px-3 py-2 rounded-xl border border-[#DEC0CA]/65 bg-[#FFFDFB] text-[#592B40] disabled:opacity-50"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-[#592B40] mb-1">Subtotal mínimo (COP)</label>
                  <input
                    type="number"
                    min={0}
                    value={minSubtotal}
                    onChange={(e) => setMinSubtotal(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-[#DEC0CA]/65 bg-[#FFFDFB] text-[#592B40]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#592B40] mb-1">Límite de usos (opcional)</label>
                  <input
                    type="number"
                    min={1}
                    placeholder="Ilimitado"
                    value={maxUses}
                    onChange={(e) => setMaxUses(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-[#DEC0CA]/65 bg-[#FFFDFB] text-[#592B40]"
                  />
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

              <div>
                <label className="block font-semibold text-[#592B40] mb-1">Descripción interna (opcional)</label>
                <input
                  type="text"
                  maxLength={200}
                  placeholder="Ej: Promo TikTok Live viernes"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-[#DEC0CA]/65 bg-[#FFFDFB] text-[#592B40]"
                />
              </div>

              <label className="flex items-center gap-2 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={active}
                  onChange={(e) => setActive(e.target.checked)}
                  className="accent-[#A84B68]"
                />
                <span className="font-semibold text-[#592B40]">Cupón activo</span>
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
                  <span>Guardar cupón</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
