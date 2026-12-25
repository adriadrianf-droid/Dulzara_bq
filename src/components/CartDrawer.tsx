import React, { useEffect, useState } from 'react';
import { X, Trash2, ArrowRight, ShoppingBag, Truck, Sparkles, Tag, Loader2 } from 'lucide-react';
import { AppliedCoupon, CartItem, StoreSettings } from '../types/store';
import { formatCOP, getCartItemKey, getVariantLabel } from '../utils/formatters';
import { getMaxOrderQuantity } from '../utils/availability';
import { CLUB_DULZARA_URL } from '../utils/seoAeoContent';
import { trackClubDulzaraClick } from '../utils/analyticsEvents';
import { computeOrderPricing } from '../../api/_lib/pricing';
import { BeautyImage } from './BeautyImage';
import { SwatchCircle } from './SwatchCircle';

interface CartDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  items: CartItem[];
  onUpdateQuantity: (cartItemKey: string, quantity: number) => void;
  onRemoveItem: (cartItemKey: string) => void;
  onProceedToCheckout: () => void;
  freeShippingThreshold: number;
  settings?: StoreSettings;
  appliedCoupon?: AppliedCoupon | null;
  onApplyCoupon?: (code: string) => Promise<{ ok: boolean; error?: string }>;
  onRemoveCoupon?: () => void;
}

export const CartDrawer: React.FC<CartDrawerProps> = ({
  isOpen,
  onClose,
  items,
  onUpdateQuantity,
  onRemoveItem,
  onProceedToCheckout,
  freeShippingThreshold,
  settings,
  appliedCoupon,
  onApplyCoupon,
  onRemoveCoupon,
}) => {
  const [showCouponForm, setShowCouponForm] = useState(false);
  const [couponInput, setCouponInput] = useState('');
  const [couponLoading, setCouponLoading] = useState(false);
  const [couponError, setCouponError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const subtotal = items.reduce(
    (sum, item) => sum + item.product.price * item.quantity,
    0
  );
  const totalUnits = items.reduce((acc, it) => acc + it.quantity, 0);

  const pricing = computeOrderPricing({
    subtotal,
    city: 'Barranquilla',
    settings: settings ?? { freeShippingThreshold },
    coupon: appliedCoupon || null,
  });

  const safeFreeShippingThreshold = pricing.freeShippingThreshold;
  const amountNeededForFreeShipping = pricing.freeShippingRemaining;
  const estimatedDulzipuntos = Math.floor(pricing.merchandiseNet / 1000);
  const progressPercent = pricing.qualifiesFreeShipping
    ? 100
    : safeFreeShippingThreshold > 0
    ? Math.min(100, Math.round((pricing.merchandiseNet / safeFreeShippingThreshold) * 100))
    : 100;

  const handleApplyCouponSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onApplyCoupon || couponLoading) return;
    const trimmed = couponInput.trim().toUpperCase();
    if (!trimmed) {
      setCouponError('Ingresa un código de cupón.');
      return;
    }
    setCouponLoading(true);
    setCouponError(null);
    const result = await onApplyCoupon(trimmed);
    setCouponLoading(false);
    if (result.ok) {
      setCouponInput('');
      setShowCouponForm(false);
    } else {
      setCouponError(result.error || 'Cupón no válido');
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Bolsa de compras"
      className="fixed inset-0 z-50 overflow-hidden"
    >
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-[#592B40]/45 backdrop-blur-xs transition-opacity"
        onClick={onClose}
        aria-hidden="true"
      />

      <div className="fixed inset-y-0 right-0 max-w-full flex pl-4 sm:pl-10">
        <div className="w-screen max-w-md h-full bg-[#FFFDFB] shadow-2xl flex flex-col border-l border-[#DEC0CA]/55 animate-in slide-in-from-right duration-300">
          
          {/* Header */}
          <div className="px-4 py-3.5 sm:p-5 border-b border-[#DEC0CA]/40 bg-[#FFFDFB] flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <ShoppingBag className="w-4.5 h-4.5 sm:w-5 sm:h-5 text-[#A84B68] shrink-0" />
              <h2 className="text-[15px] sm:text-base font-serif-brand font-semibold text-[#592B40] truncate">
                Tu Bolsa de Compras
              </h2>
              <span className="inline-flex items-center gap-1.5 pl-1 pr-2.5 py-1 rounded-xl bg-[#F7ECEF] border border-[#DEC0CA]/55 shadow-2xs whitespace-nowrap shrink-0">
                <span className="min-w-[18px] h-[18px] px-1 rounded-lg bg-[#A84B68] text-white text-[10.5px] font-sans font-bold leading-none inline-flex items-center justify-center tabular-nums">
                  {totalUnits}
                </span>
                <span className="text-[11px] font-sans font-semibold tracking-[0.01em] leading-none text-[#592B40]">
                  {totalUnits === 1 ? 'artículo' : 'artículos'}
                </span>
              </span>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar bolsa"
              className="p-1.5 text-[#7A4E63] hover:text-[#592B40] rounded-full hover:bg-[#F7ECEF] cursor-pointer transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Free Shipping Dynamic Progress */}
          <div className="px-4 sm:px-5 py-3 bg-[#FBF5F7] border-b border-[#DEC0CA]/40 shrink-0" data-testid="cart-free-shipping-bar">
            <div className="flex items-center justify-between gap-2 text-xs text-[#592B40] mb-1.5 font-medium">
              <span className="flex items-center gap-1.5 min-w-0">
                <Truck className="w-3.5 h-3.5 text-[#A84B68] shrink-0" />
                {pricing.qualifiesFreeShipping ? (
                  <span className="text-[#215B44] font-semibold">
                    {pricing.freeShippingByCoupon
                      ? '¡Envío gratis desbloqueado con tu cupón! ✨'
                      : '¡Listo! Tienes envío gratis en Barranquilla y Soledad ✨'}
                  </span>
                ) : (
                  <span>
                    Te faltan <strong className="text-[#A84B68]">{formatCOP(amountNeededForFreeShipping)} COP</strong> para envío gratis en Barranquilla y Soledad ✨
                  </span>
                )}
              </span>
              <span className="tabular-nums font-semibold text-[#7A4E63] shrink-0">
                {progressPercent}%
              </span>
            </div>
            <div className="w-full bg-[#F7ECEF] rounded-full h-1.5 overflow-hidden border border-[#DEC0CA]/35">
              <div
                className="bg-gradient-to-r from-[#E6C1CC] via-[#BC6480] to-[#A84B68] h-full rounded-full transition-all duration-300"
                style={{ width: `${progressPercent}%` }}
              />
            </div>
          </div>

          {/* Cart Item List */}
          <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-4 bg-[#FCF8FA]/45">
            {items.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center p-6 space-y-3">
                <div className="w-16 h-16 rounded-full bg-[#F7ECEF] border border-[#DEC0CA]/45 flex items-center justify-center text-[#A84B68]">
                  <ShoppingBag className="w-8 h-8" />
                </div>
                <h3 className="text-base font-serif-brand font-medium text-[#592B40]">
                  Tu bolsa está vacía
                </h3>
                <p className="text-xs text-[#7A4E63] max-w-xs">
                  Descubre nuestras fórmulas botánicas y productos de maquillaje pensados para ti.
                </p>
                <button
                  type="button"
                  onClick={onClose}
                  className="btn-dulzara-primary mt-2 inline-flex items-center justify-center min-h-[40px] px-5 py-2.5 text-xs font-semibold leading-none rounded-full cursor-pointer"
                >
                  Explorar productos
                </button>
              </div>
            ) : (
              items.map((item) => {
                const itemKey = getCartItemKey(item.product.id, item.selectedShade?.id);
                const matchingShade =
                  item.selectedShade && item.product.shades
                    ? item.product.shades.find((s) => s.id === item.selectedShade?.id)
                    : undefined;
                const maxStock = getMaxOrderQuantity(item.product, matchingShade);
                const itemImageUrl =
                  matchingShade?.imageUrl?.trim()
                    ? matchingShade.imageUrl
                    : item.product.imageUrl;

                return (
                  <div
                    key={itemKey}
                    className="flex gap-4 p-3 rounded-2xl bg-[#FFFDFB] border border-[#DEC0CA]/45 hover:border-[#DEC0CA]/70 transition-colors shadow-2xs"
                  >
                    {/* Thumbnail */}
                    <div className="w-20 h-20 rounded-xl overflow-hidden shrink-0 bg-[#FBF5F7] border border-[#DEC0CA]/30">
                      <BeautyImage
                        src={itemImageUrl}
                        alt={item.product.name}
                        category={item.product.category}
                        sizePreset="thumb"
                        className="w-full h-full object-cover"
                      />
                    </div>

                    {/* Details */}
                    <div className="flex-1 flex flex-col justify-between">
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <h4 className="text-xs font-semibold text-[#592B40] line-clamp-2">
                            {item.product.name}
                          </h4>
                          <button
                            type="button"
                            onClick={() => onRemoveItem(itemKey)}
                            aria-label={`Eliminar ${item.product.name}`}
                            className="text-[#7A4E63]/75 hover:text-[#A6203F] hover:bg-[#FDF0F3] rounded-lg p-1 transition-colors cursor-pointer"
                            title="Eliminar de la bolsa"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <div className="mt-0.5">
                          <span className="text-[11px] uppercase tracking-wider text-[#A84B68] font-medium">
                            {item.product.category}
                          </span>
                        </div>

                        {/* Selected Shade Pill */}
                        {item.selectedShade && (
                          <div className="mt-1 flex items-center gap-1.5 text-[11px] text-[#592B40] bg-[#F7ECEF] px-2 py-0.5 rounded-full w-fit border border-[#DEC0CA]/50">
                            <SwatchCircle
                              colorHex={item.selectedShade.colorHex}
                              finish={item.selectedShade.finish}
                              name={item.selectedShade.name}
                              size="xs"
                            />
                            <span className="font-medium">
                              {getVariantLabel(item.product.variantType)}: {item.selectedShade.name}
                            </span>
                          </div>
                        )}
                      </div>

                      <div className="flex items-center justify-between pt-2 gap-2">
                        {/* Quantity Stepper */}
                        <div className="flex items-center gap-2 min-w-0">
                          <div className="flex items-center border border-[#DEC0CA]/60 rounded-lg bg-[#FFFDFB] overflow-hidden shrink-0">
                            <button
                              type="button"
                              onClick={() => onUpdateQuantity(itemKey, item.quantity - 1)}
                              className="px-2 py-1 min-h-[26px] inline-flex items-center justify-center text-xs leading-none text-[#592B40] hover:bg-[#F7ECEF] transition-colors cursor-pointer"
                              aria-label="Disminuir cantidad"
                            >
                              -
                            </button>
                            <span className="px-2.5 py-1 min-h-[26px] inline-flex items-center justify-center text-xs font-semibold leading-none text-[#592B40] tabular-nums min-w-6 text-center">
                              {item.quantity}
                            </span>
                            <button
                              type="button"
                              onClick={() => onUpdateQuantity(itemKey, item.quantity + 1)}
                              disabled={item.quantity >= maxStock}
                              className="px-2 py-1 min-h-[26px] inline-flex items-center justify-center text-xs leading-none text-[#592B40] hover:bg-[#F7ECEF] disabled:opacity-30 transition-colors cursor-pointer"
                              aria-label="Aumentar cantidad"
                            >
                              +
                            </button>
                          </div>
                          {maxStock > 0 && maxStock < 999 && item.quantity >= maxStock && (
                            <span className="text-[10px] font-medium text-[#A84B68] leading-tight">
                              {maxStock === 1 ? 'Última unidad' : 'Máx. disp.'}
                            </span>
                          )}
                        </div>

                        <div className="text-right">
                          <span className="text-xs font-bold text-[#592B40] tabular-nums">
                            {formatCOP(item.product.price * item.quantity)}
                          </span>
                          {item.quantity > 1 && (
                            <span className="block text-[10px] text-[#7A4E63] tabular-nums">
                              {formatCOP(item.product.price)} c/u
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Footer Checkout action */}
          {items.length > 0 && (
            <div className="p-4 sm:p-5 border-t border-[#DEC0CA]/45 bg-[#FBF5F7] space-y-3 shrink-0">
              {/* Compact coupon control */}
              {onApplyCoupon && (
                <div className="space-y-1.5">
                  {appliedCoupon ? (
                    <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#E8F3EC] border border-[#215B44]/25 text-xs">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <Tag className="w-3.5 h-3.5 text-[#215B44] shrink-0" />
                        <span className="font-semibold text-[#215B44] truncate">
                          Cupón {appliedCoupon.code}
                        </span>
                        {pricing.couponMinSubtotalRemaining > 0 && (
                          <span className="text-[10.5px] text-[#7A4E63] truncate">
                            (faltan {formatCOP(pricing.couponMinSubtotalRemaining)})
                          </span>
                        )}
                      </div>
                      {onRemoveCoupon && (
                        <button
                          type="button"
                          onClick={onRemoveCoupon}
                          aria-label="Quitar cupón"
                          className="text-[11px] font-semibold text-[#7A4E63] hover:text-[#A6203F] shrink-0 cursor-pointer"
                        >
                          Quitar
                        </button>
                      )}
                    </div>
                  ) : !showCouponForm ? (
                    <button
                      type="button"
                      onClick={() => {
                        setShowCouponForm(true);
                        setCouponError(null);
                      }}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#A84B68] hover:text-[#8F3B56] transition-colors cursor-pointer"
                    >
                      <Tag className="w-3.5 h-3.5" />
                      <span>¿Tienes cupón?</span>
                    </button>
                  ) : (
                    <form onSubmit={handleApplyCouponSubmit} className="space-y-1.5">
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          value={couponInput}
                          onChange={(e) => {
                            setCouponInput(e.target.value.toUpperCase());
                            if (couponError) setCouponError(null);
                          }}
                          placeholder="Ej: DULZA10"
                          aria-label="Código de cupón"
                          className="min-w-0 flex-1 px-3 py-1.5 text-xs rounded-xl border border-[#DEC0CA]/70 bg-[#FFFDFB] text-[#592B40] placeholder:text-[#7A4E63]/70 focus:border-[#A84B68] focus:outline-none uppercase"
                        />
                        <button
                          type="submit"
                          disabled={couponLoading}
                          className="px-3 py-1.5 rounded-xl bg-[#A84B68] text-white text-xs font-semibold hover:bg-[#8F3B56] disabled:opacity-60 shrink-0 cursor-pointer inline-flex items-center gap-1"
                        >
                          {couponLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Aplicar'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setShowCouponForm(false);
                            setCouponError(null);
                          }}
                          aria-label="Cancelar cupón"
                          className="p-1.5 text-[#7A4E63] hover:text-[#592B40] cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      {couponError && (
                        <p className="text-[11px] text-[#A6203F] font-medium">{couponError}</p>
                      )}
                    </form>
                  )}
                </div>
              )}

              <div className="space-y-1.5 text-xs">
                <div className="flex justify-between text-[#7A4E63]">
                  <span>Subtotal estimado</span>
                  <span className="font-semibold text-[#592B40] tabular-nums">{formatCOP(subtotal)}</span>
                </div>
                {pricing.couponApplied && pricing.discount > 0 && (
                  <div className="flex justify-between text-[#215B44]" data-testid="cart-discount-row">
                    <span>Descuento ({appliedCoupon?.code})</span>
                    <span className="font-semibold tabular-nums">-{formatCOP(pricing.discount)}</span>
                  </div>
                )}
                <div className="flex justify-between text-[#7A4E63]">
                  <span>Domicilio (Barranquilla / Soledad)</span>
                  <span className="tabular-nums">
                    {pricing.qualifiesFreeShipping ? (
                      <span className="text-[#215B44] bg-[#E8F3EC] px-2 py-0.5 rounded-full font-semibold">¡GRATIS!</span>
                    ) : (
                      'Calculado al checkout'
                    )}
                  </span>
                </div>
                <div className="pt-2 border-t border-[#DEC0CA]/40 flex justify-between text-sm font-bold text-[#592B40]">
                  <span>Total productos</span>
                  <span className="tabular-nums" data-testid="cart-net-total">{formatCOP(pricing.merchandiseNet)}</span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  onClose();
                  onProceedToCheckout();
                }}
                className="btn-dulzara-primary w-full py-3.5 px-4 font-semibold text-sm rounded-full shadow-sm hover:shadow-md flex items-center justify-center gap-2 active:scale-98 cursor-pointer"
              >
                <span className="leading-none">Proceder a la entrega</span>
                <ArrowRight className="w-4 h-4 shrink-0" />
              </button>

              {estimatedDulzipuntos > 0 && (
                <div className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-[#FFFDFB] border border-[#DEC0CA]/55 text-[11px] text-[#592B40]" data-testid="cart-dulzipuntos-banner">
                  <Sparkles className="w-3.5 h-3.5 text-[#A84B68] shrink-0" aria-hidden="true" />
                  <span>
                    Con esta compra sumarías aprox.{' '}
                    <strong className="tabular-nums text-[#A84B68]">
                      {estimatedDulzipuntos} Dulzipuntos
                    </strong>{' '}
                    en{' '}
                    <a
                      href={CLUB_DULZARA_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() =>
                        trackClubDulzaraClick({
                          cart_value_cop: pricing.merchandiseNet,
                          source_location: 'cart_drawer',
                        })
                      }
                      className="font-semibold text-[#A84B68] underline underline-offset-2 hover:text-[#8F3B56]"
                    >
                      Club Dulzara ♡
                    </a>
                  </span>
                </div>
              )}

              <p className="text-[11px] text-center text-[#7A4E63]">
                Sin necesidad de crear cuenta · Finalización directa por WhatsApp
              </p>
            </div>
          )}

        </div>
      </div>
    </div>
  );
};
