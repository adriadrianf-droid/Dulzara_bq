import React, { useState, useEffect, useRef } from 'react';
import { MessageCircle, Copy, Check, ArrowRight, Package, X, Share2, RotateCcw, AlertTriangle, Sparkles } from 'lucide-react';
import { Order } from '../types/store';
import {
  formatCOP,
  buildWhatsAppMessage,
  getVariantLabel,
  getCartItemKey,
} from '../utils/formatters';
import { CLUB_DULZARA_URL } from '../utils/seoAeoContent';
import { trackWhatsappOrderClick } from '../utils/analyticsEvents';
import { SwatchCircle } from './SwatchCircle';

interface OrderConfirmationModalProps {
  order: Order | null;
  whatsappUrl: string;
  fullMessage?: string;
  isCompact?: boolean;
  priceAdjusted?: {
    clientQuotedTotal: number;
    serverTotal: number;
  };
  onRestoreCart?: () => void;
  onClose: () => void;
}

export const OrderConfirmationModal: React.FC<OrderConfirmationModalProps> = ({
  order,
  whatsappUrl,
  fullMessage,
  isCompact = false,
  priceAdjusted,
  onRestoreCart,
  onClose,
}) => {
  const [copied, setCopied] = useState(false);
  const [restored, setRestored] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setRestored(false);
  }, [order?.id]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!order) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [order, onClose]);

  if (!order) return null;

  const getFullOrderText = () =>
    fullMessage ||
    buildWhatsAppMessage(
      order.id,
      order.customer,
      order.items,
      order.subtotal,
      order.shippingCost,
      order.total,
      order.couponCode || (typeof order.discount === 'number' && order.discount > 0)
        ? { couponCode: order.couponCode, discount: order.discount }
        : undefined
    );

  const handleCopyMessage = async () => {
    const text = getFullOrderText();
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const textarea = document.createElement('textarea');
        textarea.value = text;
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand('copy');
        document.body.removeChild(textarea);
      }
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      setCopied(true);
      copyTimerRef.current = window.setTimeout(() => {
        setCopied(false);
        copyTimerRef.current = null;
      }, 2500);
    } catch {
      // Clipboard blocked in restricted browser contexts; user still has direct WhatsApp link
    }
  };

  const canWebShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  const handleShareMessage = async () => {
    if (!canWebShare) {
      await handleCopyMessage();
      return;
    }
    try {
      await navigator.share({
        title: `Pedido Dulzara #${order.id}`,
        text: getFullOrderText(),
      });
    } catch {
      // Cancelled by user or unsupported context
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Confirmación de pedido"
      className="fixed inset-0 z-50 overflow-hidden bg-[#592B40]/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6 animate-in fade-in duration-200"
    >
      <div className="fixed inset-0" onClick={onClose} aria-hidden="true" />
      <div className="relative w-full max-w-xl bg-[#FFFDFB] rounded-3xl shadow-2xl overflow-hidden border border-[#DEC0CA]/60 z-10 max-h-[90dvh] flex flex-col">
        
        {/* Momento Mágico de Agradecimiento */}
        <div className="relative pt-5 pb-5 px-6 bg-gradient-to-b from-[#F7ECEF] via-[#FBF5F7] to-[#FFFDFB] flex flex-col items-center justify-center text-center border-b border-[#DEC0CA]/45 overflow-hidden shrink-0">
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar confirmación"
            className="absolute top-3 right-3 z-10 p-1.5 rounded-full text-[#7A4E63] hover:text-[#592B40] hover:bg-[#FFFDFB] transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
          {/* Subtle 4-pointed sparkles */}
          <span aria-hidden="true" className="select-none absolute top-3 left-6 text-[#E6C1CC] text-lg font-serif pointer-events-none">✦</span>
          <span aria-hidden="true" className="select-none absolute top-4 right-11 text-[#E6C1CC] text-xl font-serif pointer-events-none">✦</span>

          {/* Logo circular centrado y enmarcado sin recortes */}
          <div className="bg-[#FFFDFB] rounded-full h-16 w-16 sm:h-20 sm:w-20 p-2 sm:p-2.5 shadow-md ring-4 ring-[#FFFDFB]/80 mb-3 flex items-center justify-center border border-[#DEC0CA]/60 shrink-0">
            <img
              src="/assets/aistudio/dulzara_logo_transparent.webp"
              alt="Logo Dulzara"
              width={80}
              height={80}
              decoding="async"
              className="w-full h-full object-contain object-center pointer-events-none select-none"
            />
          </div>

          <h2 className="text-xl sm:text-2xl font-serif-brand font-semibold text-[#592B40] leading-snug px-4">
            ¡Gracias por brillar con Dulzara, hermosa! 💖
          </h2>

          <p className="text-xs sm:text-sm font-medium text-[#A84B68] mt-1 font-sans">
            Amamos tenerte aquí.
          </p>
        </div>

        {/* Content */}
        <div className="flex-1 min-h-0 overflow-y-auto p-5 sm:p-6 space-y-5">

          {priceAdjusted && (
            <div className="p-3.5 rounded-2xl bg-[#FBF5F7] border border-[#DEC0CA]/65 text-[#592B40] text-xs flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-[#A84B68] shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-semibold">Actualizamos tu total con el precio vigente de la tienda</p>
                <p className="text-[11px] text-[#7A4E63] leading-relaxed">
                  Al validar tu pedido con el catálogo oficial de Dulzara, el total cambió de{' '}
                  <strong className="text-[#592B40] tabular-nums">{formatCOP(priceAdjusted.clientQuotedTotal)}</strong> a{' '}
                  <strong className="text-[#A84B68] tabular-nums">{formatCOP(priceAdjusted.serverTotal)}</strong>. El botón de WhatsApp y el resumen inferior ya reflejan el valor actualizado.
                </p>
              </div>
            </div>
          )}

          {/* Main Action: Open WhatsApp */}
          <div className="p-4 rounded-2xl bg-[#E8F3EC] border border-[#215B44]/25 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#215B44] flex items-center gap-1.5">
                <MessageCircle className="w-4 h-4 text-[#215B44]" />
                Confirmación por WhatsApp
              </span>
              <span className="text-[10px] uppercase font-bold text-[#215B44] bg-[#FFFDFB] border border-[#215B44]/25 px-2 py-0.5 rounded-md">
                Ref #{order.id}
              </span>
            </div>
            <p className="text-xs text-[#215B44]">
              Toca el botón verde a continuación para abrir WhatsApp y enviar tu mensaje con el resumen ya redactado:
            </p>
            {isCompact && (
              <p className="text-[11px] text-[#215B44] bg-[#FFFDFB] border border-[#215B44]/25 rounded-xl px-3 py-2">
                Como tu pedido tiene muchos productos, el enlace directo lleva un resumen compacto para evitar recortes en WhatsApp. Puedes usar <strong>Copiar detalle completo</strong> si deseas pegar toda la lista en el chat.
              </p>
            )}
            <div className="flex flex-col sm:flex-row gap-2 pt-1.5">
              <a
                href={whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() =>
                  trackWhatsappOrderClick({
                    cart_value_cop: order.total,
                    source_location: 'order_confirmation',
                  })
                }
                className="btn-dulzara-whatsapp flex-1 min-h-[44px] py-3 px-5 font-bold text-sm rounded-full text-center flex items-center justify-center gap-2 shadow-sm hover:shadow-md active:scale-98"
              >
                <MessageCircle className="w-5 h-5 fill-white text-[#215B44] shrink-0" />
                <span className="leading-none">ABRIR CHAT DE WHATSAPP</span>
              </a>
              <button
                type="button"
                onClick={handleCopyMessage}
                className="min-h-[44px] py-3 px-4 bg-[#FFFDFB] border border-[#215B44]/35 text-[#215B44] text-xs font-semibold rounded-full hover:bg-[#E8F3EC] transition-colors flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
              >
                {copied ? <Check className="w-4 h-4 text-[#215B44] shrink-0" /> : <Copy className="w-4 h-4 text-[#215B44] shrink-0" />}
                <span className="leading-none">{copied ? '¡Copiado!' : isCompact ? 'Copiar detalle completo' : 'Copiar Mensaje'}</span>
              </button>
              {isCompact && canWebShare && (
                <button
                  type="button"
                  onClick={handleShareMessage}
                  className="min-h-[44px] py-3 px-3.5 bg-[#FFFDFB] border border-[#215B44]/35 text-[#215B44] text-xs font-semibold rounded-full hover:bg-[#E8F3EC] transition-colors flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
                  aria-label="Compartir pedido completo"
                >
                  <Share2 className="w-4 h-4 text-[#215B44] shrink-0" />
                  <span className="sm:hidden leading-none">Compartir</span>
                </button>
              )}
            </div>
          </div>

          {/* Delivery Details */}
          <div className="p-4 rounded-2xl bg-[#FBF5F7] border border-[#DEC0CA]/45 space-y-2 text-xs">
            <h4 className="font-semibold text-[#592B40] text-[11px] uppercase tracking-wider">
              Datos de Envío:
            </h4>
            <div className="grid grid-cols-2 gap-2 text-[#592B40]">
              <div>
                <span className="text-[#7A4E63] block">Destinatario:</span>
                <strong>{order.customer.fullName}</strong>
              </div>
              <div>
                <span className="text-[#7A4E63] block">Teléfono:</span>
                <strong>{order.customer.phone}</strong>
              </div>
              <div>
                <span className="text-[#7A4E63] block">Destino:</span>
                <span>{order.customer.city}, {order.customer.department}</span>
              </div>
              <div>
                <span className="text-[#7A4E63] block">Dirección:</span>
                <span>{order.customer.address} ({order.customer.neighborhood})</span>
              </div>
            </div>
            {order.customer.notes && (
              <div className="pt-1 text-[#7A4E63] italic border-t border-[#DEC0CA]/35">
                Observaciones: {order.customer.notes}
              </div>
            )}
          </div>

          {/* Items summary */}
          <div className="space-y-2">
            <h4 className="font-semibold text-[#592B40] text-[11px] uppercase tracking-wider flex items-center gap-1.5">
              <Package className="w-3.5 h-3.5 text-[#A84B68]" />
              Resumen de compra ({order.items.length}):
            </h4>
            <div className="divide-y divide-[#DEC0CA]/35 border border-[#DEC0CA]/45 rounded-xl overflow-hidden bg-[#FFFDFB]">
              {order.items.map((it) => (
                <div
                  key={getCartItemKey(it.productId, it.selectedShade?.id)}
                  className="p-3 flex items-center justify-between text-xs gap-2"
                >
                  <div>
                    <span className="font-medium text-[#592B40] block">{it.name}</span>
                    {it.selectedShade && (
                      <span className="inline-flex items-center gap-1.5 text-[11px] text-[#592B40] bg-[#F7ECEF] px-2 py-0.5 rounded-full my-0.5 border border-[#DEC0CA]/50">
                        <SwatchCircle
                          colorHex={it.selectedShade.colorHex}
                          finish={it.selectedShade.finish}
                          name={it.selectedShade.name}
                          size="xs"
                        />
                        <span className="font-medium">
                          {getVariantLabel(it.variantType)}: {it.selectedShade.name}
                        </span>
                      </span>
                    )}
                    <span className="text-[#7A4E63] block">
                      Cantidad: {it.quantity} × {formatCOP(it.price)}
                    </span>
                  </div>
                  <span className="font-bold text-[#592B40] tabular-nums shrink-0">
                    {formatCOP(it.price * it.quantity)}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Totals */}
          <div className="p-3.5 bg-[#FBF5F7] rounded-xl border border-[#DEC0CA]/50 space-y-1.5 text-xs">
            <div className="flex justify-between text-[#7A4E63]">
              <span>Subtotal:</span>
              <span className="tabular-nums text-[#592B40]">{formatCOP(order.subtotal)}</span>
            </div>
            {typeof order.discount === 'number' && order.discount > 0 ? (
              <div className="flex justify-between text-[#215B44]">
                <span>{order.couponCode ? `Cupón (${order.couponCode}):` : 'Descuento:'}</span>
                <span className="tabular-nums font-semibold">-{formatCOP(order.discount)}</span>
              </div>
            ) : order.couponCode ? (
              <div className="flex items-center justify-between gap-2 text-[#215B44]">
                <span>Código Club Dulzara:</span>
                <span className="font-semibold text-right">
                  <span className="font-mono">{order.couponCode}</span>{' '}
                  <span className="text-[10.5px] font-normal text-[#7A4E63]">(se valida en WhatsApp)</span>
                </span>
              </div>
            ) : null}
            <div className="flex justify-between text-[#7A4E63]">
              <span>Costo de envío:</span>
              <span className="tabular-nums text-[#592B40]">
                {order.shippingCost === 0 ? (
                  <strong className="text-[#215B44]">GRATIS</strong>
                ) : (
                  formatCOP(order.shippingCost)
                )}
              </span>
            </div>
            <div className="pt-2 border-t border-[#DEC0CA]/45 flex justify-between text-sm font-bold text-[#592B40]">
              <span>Total:</span>
              <span className="text-[#A84B68] tabular-nums">{formatCOP(order.total)}</span>
            </div>
          </div>

          {(() => {
            const estPoints = Math.floor(Math.max(0, order.subtotal - (order.discount || 0)) / 1000);
            if (estPoints <= 0) return null;
            return (
              <div
                data-testid="confirmation-dulzipuntos-banner"
                className="flex items-start gap-2 px-3.5 py-2.5 rounded-2xl bg-[#FFFDFB] border border-[#DEC0CA]/60 text-[11.5px] text-[#592B40]"
              >
                <Sparkles className="w-4 h-4 text-[#A84B68] shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  Al confirmar tu pago por WhatsApp, esta compra suma aprox.{' '}
                  <strong className="tabular-nums text-[#A84B68]">{estPoints} Dulzipuntos</strong> en{' '}
                  <a
                    href={CLUB_DULZARA_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-semibold text-[#A84B68] underline underline-offset-2 hover:text-[#8F3B56]"
                  >
                    Club Dulzara ♡
                  </a>
                </span>
              </div>
            );
          })()}

        </div>

        {/* Footer */}
        <div className="p-4 border-t border-[#DEC0CA]/40 bg-[#FFFDFB] shrink-0 space-y-2">
          <button
            type="button"
            onClick={onClose}
            className="btn-dulzara-dark w-full min-h-[42px] py-3 px-4 font-semibold text-xs rounded-full flex items-center justify-center gap-2 cursor-pointer"
          >
            <span className="leading-none">Volver a la tienda</span>
            <ArrowRight className="w-3.5 h-3.5 shrink-0" />
          </button>
          {onRestoreCart && (
            <button
              type="button"
              disabled={restored}
              onClick={() => {
                onRestoreCart();
                setRestored(true);
              }}
              className="w-full py-2 px-3 text-[11px] font-medium text-[#A84B68] hover:text-[#8F3B56] transition-colors flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>
                {restored
                  ? 'Productos restaurados en tu bolsa'
                  : '¿Necesitas editar tu pedido? Restaurar productos en mi bolsa'}
              </span>
            </button>
          )}
        </div>

      </div>
    </div>
  );
};
