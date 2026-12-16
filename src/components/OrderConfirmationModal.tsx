import React, { useState, useEffect, useRef } from 'react';
import { MessageCircle, Copy, Check, ArrowRight, Package, X, Share2, RotateCcw, AlertTriangle } from 'lucide-react';
import { Order } from '../types/store';
import {
  formatCOP,
  buildWhatsAppMessage,
  getVariantLabel,
  getCartItemKey,
} from '../utils/formatters';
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
      order.total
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
    <div className="fixed inset-0 z-50 overflow-hidden bg-black/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6 animate-in fade-in duration-200">
      <div className="fixed inset-0" onClick={onClose} aria-hidden="true" />
      <div className="relative w-full max-w-xl bg-white rounded-3xl shadow-2xl overflow-hidden border border-[#E8BFCB] z-10 max-h-[90dvh] flex flex-col">
        
        {/* Momento Mágico de Agradecimiento */}
        <div className="relative pt-5 pb-5 px-6 bg-gradient-to-b from-[#F7E5E9] via-[#F7E5E9]/60 to-[#FFFDF9] flex flex-col items-center justify-center text-center border-b border-[#E8BFCB]/50 overflow-hidden shrink-0">
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar confirmación"
            className="absolute top-3 right-3 z-10 p-1.5 rounded-full text-[#382A30]/60 hover:text-[#382A30] hover:bg-white/80 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
          {/* Subtle 4-pointed sparkles */}
          <span aria-hidden="true" className="select-none absolute top-3 left-6 text-[#B9788B]/30 text-lg font-serif pointer-events-none">✦</span>
          <span aria-hidden="true" className="select-none absolute top-4 right-11 text-[#B9788B]/30 text-xl font-serif pointer-events-none">✦</span>

          {/* Logo circular centrado y enmarcado sin recortes */}
          <div className="bg-white rounded-full h-16 w-16 sm:h-20 sm:w-20 p-2 sm:p-2.5 shadow-[0_6px_18px_-6px_rgba(185,120,139,0.35)] ring-4 ring-white/70 mb-3 flex items-center justify-center border border-[#E8BFCB]/70 shrink-0">
            <img
              src="/assets/aistudio/dulzara_logo_transparent.webp"
              alt="Logo Dulzara"
              width={80}
              height={80}
              decoding="async"
              className="w-full h-full object-contain object-center pointer-events-none select-none"
            />
          </div>

          <h2 className="text-xl sm:text-2xl font-serif-brand font-semibold text-[#382A30] leading-snug px-4">
            ¡Gracias por brillar con Dulzara, hermosa! 💖
          </h2>

          <p className="text-xs sm:text-sm font-medium text-[#B9788B] mt-1 font-sans">
            Amamos tenerte aquí.
          </p>
        </div>

        {/* Content */}
        <div className="flex-1 min-h-0 overflow-y-auto p-5 sm:p-6 space-y-5">

          {priceAdjusted && (
            <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-amber-950 text-xs flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-semibold">Actualizamos tu total con el precio vigente de la tienda</p>
                <p className="text-[11px] text-amber-900/90 leading-relaxed">
                  Al validar tu pedido con el catálogo oficial de Dulzara, el total cambió de{' '}
                  <strong className="tabular-nums">{formatCOP(priceAdjusted.clientQuotedTotal)}</strong> a{' '}
                  <strong className="tabular-nums">{formatCOP(priceAdjusted.serverTotal)}</strong>. El botón de WhatsApp y el resumen inferior ya reflejan el valor actualizado.
                </p>
              </div>
            </div>
          )}

          {/* Main Action: Open WhatsApp */}
          <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-emerald-900 flex items-center gap-1.5">
                <MessageCircle className="w-4 h-4 text-emerald-700" />
                Confirmación por WhatsApp
              </span>
              <span className="text-[10px] uppercase font-bold text-emerald-700 bg-emerald-100 px-2 py-0.5 rounded-md">
                Ref #{order.id}
              </span>
            </div>
            <p className="text-xs text-emerald-800">
              Toca el botón verde a continuación para abrir WhatsApp y enviar tu mensaje con el resumen ya redactado:
            </p>
            {isCompact && (
              <p className="text-[11px] text-emerald-900/90 bg-white/80 border border-emerald-200 rounded-xl px-3 py-2">
                Como tu pedido tiene muchos productos, el enlace directo lleva un resumen compacto para evitar recortes en WhatsApp. Puedes usar <strong>Copiar detalle completo</strong> si deseas pegar toda la lista en el chat.
              </p>
            )}
            <div className="flex flex-col sm:flex-row gap-2 pt-1.5">
              <a
                href={whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex-1 py-3 px-5 bg-[#25D366] hover:bg-[#20ba5a] text-white font-bold text-sm rounded-full text-center flex items-center justify-center gap-2 shadow-sm hover:shadow transition-all active:scale-98"
              >
                <MessageCircle className="w-5 h-5 fill-white text-[#25D366]" />
                <span>ABRIR CHAT DE WHATSAPP</span>
              </a>
              <button
                type="button"
                onClick={handleCopyMessage}
                className="py-3 px-4 bg-white border border-emerald-300 text-emerald-900 text-xs font-semibold rounded-full hover:bg-emerald-50 transition-colors flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
              >
                {copied ? <Check className="w-4 h-4 text-emerald-700" /> : <Copy className="w-4 h-4 text-emerald-700" />}
                <span>{copied ? '¡Copiado!' : isCompact ? 'Copiar detalle completo' : 'Copiar Mensaje'}</span>
              </button>
              {isCompact && canWebShare && (
                <button
                  type="button"
                  onClick={handleShareMessage}
                  className="py-3 px-3.5 bg-white border border-emerald-300 text-emerald-900 text-xs font-semibold rounded-full hover:bg-emerald-50 transition-colors flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
                  aria-label="Compartir pedido completo"
                >
                  <Share2 className="w-4 h-4 text-emerald-700" />
                  <span className="sm:hidden">Compartir</span>
                </button>
              )}
            </div>
          </div>

          {/* Delivery Details */}
          <div className="p-4 rounded-2xl bg-[#F7E5E9]/40 border border-[#E8BFCB]/40 space-y-2 text-xs">
            <h4 className="font-semibold text-[#382A30] text-[11px] uppercase tracking-wider">
              Datos de Envío:
            </h4>
            <div className="grid grid-cols-2 gap-2 text-[#382A30]/80">
              <div>
                <span className="text-[#382A30]/50 block">Destinatario:</span>
                <strong>{order.customer.fullName}</strong>
              </div>
              <div>
                <span className="text-[#382A30]/50 block">Teléfono:</span>
                <strong>{order.customer.phone}</strong>
              </div>
              <div>
                <span className="text-[#382A30]/50 block">Destino:</span>
                <span>{order.customer.city}, {order.customer.department}</span>
              </div>
              <div>
                <span className="text-[#382A30]/50 block">Dirección:</span>
                <span>{order.customer.address} ({order.customer.neighborhood})</span>
              </div>
            </div>
            {order.customer.notes && (
              <div className="pt-1 text-[#382A30]/70 italic border-t border-[#E8BFCB]/30">
                Observaciones: {order.customer.notes}
              </div>
            )}
          </div>

          {/* Items summary */}
          <div className="space-y-2">
            <h4 className="font-semibold text-[#382A30] text-[11px] uppercase tracking-wider flex items-center gap-1.5">
              <Package className="w-3.5 h-3.5 text-[#B9788B]" />
              Resumen de compra ({order.items.length}):
            </h4>
            <div className="divide-y divide-[#F7E5E9] border border-[#F7E5E9] rounded-xl overflow-hidden bg-[#FFFDF9]">
              {order.items.map((it) => (
                <div
                  key={getCartItemKey(it.productId, it.selectedShade?.id)}
                  className="p-3 flex items-center justify-between text-xs gap-2"
                >
                  <div>
                    <span className="font-medium text-[#382A30] block">{it.name}</span>
                    {it.selectedShade && (
                      <span className="inline-flex items-center gap-1.5 text-[11px] text-[#382A30]/85 bg-[#F7E5E9]/70 px-2 py-0.5 rounded-full my-0.5 border border-[#E8BFCB]/50">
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
                    <span className="text-[#382A30]/50 block">
                      Cantidad: {it.quantity} × {formatCOP(it.price)}
                    </span>
                  </div>
                  <span className="font-bold text-[#382A30] tabular-nums shrink-0">
                    {formatCOP(it.price * it.quantity)}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Totals */}
          <div className="p-3.5 bg-[#FFFDF9] rounded-xl border border-[#E8BFCB]/50 space-y-1.5 text-xs">
            <div className="flex justify-between text-[#382A30]/70">
              <span>Subtotal:</span>
              <span className="tabular-nums">{formatCOP(order.subtotal)}</span>
            </div>
            <div className="flex justify-between text-[#382A30]/70">
              <span>Costo de envío:</span>
              <span className="tabular-nums">
                {order.shippingCost === 0 ? 'GRATIS' : formatCOP(order.shippingCost)}
              </span>
            </div>
            <div className="pt-2 border-t border-[#E8BFCB]/40 flex justify-between text-sm font-bold text-[#382A30]">
              <span>Total:</span>
              <span className="text-[#B9788B] tabular-nums">{formatCOP(order.total)}</span>
            </div>
          </div>

        </div>

        {/* Footer */}
        <div className="p-4 border-t border-[#F7E5E9] bg-[#FFFDF9] shrink-0 space-y-2">
          <button
            type="button"
            onClick={onClose}
            className="w-full py-3 px-4 bg-[#382A30] hover:bg-[#4a3941] text-white font-medium text-xs rounded-full transition-colors flex items-center justify-center gap-2 cursor-pointer"
          >
            <span>Volver a la tienda</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
          {onRestoreCart && (
            <button
              type="button"
              disabled={restored}
              onClick={() => {
                onRestoreCart();
                setRestored(true);
              }}
              className="w-full py-2 px-3 text-[11px] font-medium text-[#B9788B] hover:text-[#96596B] transition-colors flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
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
