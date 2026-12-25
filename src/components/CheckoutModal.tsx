import React, { useState, useRef, useEffect } from 'react';
import { X, MessageCircle, AlertCircle, ShieldCheck, Loader2, MapPin, Tag, Truck, Sparkles } from 'lucide-react';
import { CartItem, CustomerInfo, Order, OrderAttribution, StoreSettings } from '../types/store';
import {
  formatCOP,
  createSafeWhatsAppOrderLink,
  getVariantLabel,
  getCartItemKey,
} from '../utils/formatters';
import { parseClubDulzaraCode } from '../utils/clubCode';
import { CLUB_DULZARA_URL } from '../utils/seoAeoContent';
import {
  storeService,
  type SubmitOrderBackgroundResult,
} from '../services/storeService';
import { computeOrderPricing } from '../../api/_lib/pricing';
import { trackClubDulzaraClick, trackWhatsappOrderClick } from '../utils/analyticsEvents';
import { SwatchCircle } from './SwatchCircle';

const COVERAGE_CITIES: {
  city: 'Barranquilla' | 'Soledad';
  placeholderNeighborhood: string;
  neighborhoods: string[];
}[] = [
  {
    city: 'Barranquilla',
    placeholderNeighborhood: 'Ej: Villa Carolina',
    neighborhoods: [
      'Villa Carolina',
      'Alto Prado',
      'El Prado',
      'Riomar',
      'Miramar',
      'Villa Santos',
      'Ciudad Jardín',
      'El Recreo',
      'Boston',
      'Los Andes',
      'Paraíso',
      'Las Delicias',
      'Las Mercedes',
      'San Felipe',
      'Olaya',
      'Nuevo Horizonte',
      'La Concepción',
      'San José',
      'Cevillar',
      'Simón Bolívar',
      'Centro',
      'Alameda del Río',
      'Villa Campestre',
    ],
  },
  {
    city: 'Soledad',
    placeholderNeighborhood: 'Ej: Los Robles',
    neighborhoods: [
      'Los Robles',
      'Villa Estadio',
      'Las Moras',
      'Portal de Las Moras',
      'Ciudadela Metropolitana',
      'Hipódromo',
      'El Parque',
      'Los Almendros',
      'Manuela Beltrán',
      'Soledad 2000',
      'Villa Katanga',
      'Tajamar',
      'Terranova',
      'Los Loteros',
      'Villa Muvdi',
      'Centro de Soledad',
    ],
  },
];

export interface CheckoutOrderResult {
  order: Order;
  whatsappUrl: string;
  fullMessage: string;
  isCompact: boolean;
  itemsBackup: CartItem[];
  priceAdjusted?: {
    clientQuotedTotal: number;
    serverTotal: number;
  };
}

interface CheckoutModalProps {
  isOpen: boolean;
  onClose: () => void;
  items: CartItem[];
  settings: StoreSettings;
  clubCode?: string | null;
  onSetClubCode?: (code: string) => { ok: boolean; error?: string };
  onClearClubCode?: () => void;
  attribution?: OrderAttribution | null;
  onOrderSuccess: (result: CheckoutOrderResult) => void;
  onOrderSyncResult?: (orderId: string, result: SubmitOrderBackgroundResult) => void;
}

export const CheckoutModal: React.FC<CheckoutModalProps> = ({
  isOpen,
  onClose,
  items,
  settings,
  clubCode,
  onSetClubCode,
  onClearClubCode,
  attribution,
  onOrderSuccess,
  onOrderSyncResult,
}) => {
  const [formData, setFormData] = useState<CustomerInfo>({
    fullName: '',
    phone: '',
    department: 'Atlántico',
    city: 'Barranquilla',
    address: '',
    neighborhood: '',
    notes: '',
  });
  const [honeypot, setHoneypot] = useState('');
  const [showClubCodeForm, setShowClubCodeForm] = useState(false);
  const [clubCodeInput, setClubCodeInput] = useState('');
  const [clubCodeError, setClubCodeError] = useState<string | null>(null);

  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [validationAlert, setValidationAlert] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const isSubmittingRef = useRef(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSubmitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isSubmitting, onClose]);

  if (!isOpen) return null;

  const activeCityConfig =
    COVERAGE_CITIES.find((c) => c.city === formData.city) || COVERAGE_CITIES[0];

  const handleCitySelect = (city: 'Barranquilla' | 'Soledad') => {
    setFormData((prev) => ({
      ...prev,
      department: 'Atlántico',
      city,
    }));
    if (formErrors.city) {
      setFormErrors((prev) => ({ ...prev, city: '' }));
    }
  };

  // Shared integer-COP pricing calculation (matches server /api/orders)
  const subtotal = items.reduce(
    (sum, item) => sum + item.product.price * item.quantity,
    0
  );
  const parsedClubCode = clubCode ? parseClubDulzaraCode(clubCode) : null;
  const pricing = computeOrderPricing({
    subtotal,
    city: formData.city,
    settings,
    coupon: null,
  });
  const shippingCost = pricing.shippingCost;
  const estimatedTotal = pricing.total;
  const estimatedDulzipuntos = Math.floor(pricing.merchandiseNet / 1000);

  const handleSaveClubCodeClick = () => {
    if (!onSetClubCode) return;
    const code = clubCodeInput.trim().toUpperCase();
    if (!code) {
      setClubCodeError('Ingresa tu código de Club Dulzara.');
      return;
    }
    const result = onSetClubCode(code);
    if (result.ok) {
      setClubCodeInput('');
      setShowClubCodeForm(false);
      setClubCodeError(null);
    } else {
      setClubCodeError(result.error || 'Formato de código inválido.');
    }
  };

  const validate = (): boolean => {
    const errors: Record<string, string> = {};

    if (!formData.fullName.trim() || formData.fullName.trim().length < 3) {
      errors.fullName = 'Por favor ingresa tu nombre y apellido.';
    }

    const cleanPhone = formData.phone.replace(/[^0-9]/g, '');
    if (!cleanPhone || cleanPhone.length < 10) {
      errors.phone = 'Ingresa un número de celular o WhatsApp de al menos 10 dígitos (ej: 3101234567).';
    }

    if (!formData.address.trim()) {
      errors.address = 'La dirección de entrega es obligatoria.';
    }

    if (!formData.neighborhood.trim()) {
      errors.neighborhood = 'Ingresa el barrio para ubicar tu entrega.';
    }

    if (formData.city !== 'Barranquilla' && formData.city !== 'Soledad') {
      errors.city = 'Selecciona Barranquilla o Soledad para tu domicilio.';
    }

    setFormErrors(errors);

    const hasErrors = Object.keys(errors).length > 0;
    if (hasErrors) {
      setValidationAlert('Por favor completa todos los campos requeridos marcados en rojo.');
      if (scrollContainerRef.current) {
        scrollContainerRef.current.scrollTo({ top: 0, behavior: 'smooth' });
      }
      return false;
    }

    setValidationAlert(null);
    return true;
  };

  const handleFinalizeWhatsAppOrder = (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingRef.current || isSubmitting) return;
    setServerError(null);

    if (!validate()) {
      return;
    }

    isSubmittingRef.current = true;
    setIsSubmitting(true);

    try {
      // Prepare order synchronously (<2ms, 0 network waits, 0 Firestore reads when catalog is loaded)
      // so WhatsApp opens immediately inside the shopper's tap/click gesture.
      const rawOrderPayload = items.map((i) => ({
        productId: i.product.id,
        quantity: i.quantity,
        selectedShade: i.selectedShade,
      }));

      const order = storeService.prepareOrderInstant(formData, rawOrderPayload, {
        clubCode: parsedClubCode?.code || null,
        attribution: attribution || null,
      });

      // Construct safe WhatsApp URL (automatically compacts huge orders to avoid URL truncation
      // while preserving the full list for copy/share in OrderConfirmationModal)
      const { whatsappUrl, fullMessage, isCompact } = createSafeWhatsAppOrderLink(
        settings.whatsappNumber,
        order
      );

      // Open WhatsApp synchronously inside the user gesture so mobile Safari/Instagram never block it
      trackWhatsappOrderClick({
        cart_value_cop: order.total,
        source_location: 'checkout_modal',
      });
      try {
        window.open(whatsappUrl, '_blank', 'noopener,noreferrer');
      } catch (openErr) {
        console.warn('Popup notice (will be accessible via confirmation modal):', openErr);
      }

      // Persist order asynchronously in parallel using keepalive (/api/orders) + resilient pending queue.
      // Never blocks WhatsApp; if server recalculates prices, notify OrderConfirmationModal transparently.
      void storeService
        .submitOrderInBackground(order, rawOrderPayload, honeypot)
        .then((syncResult) => {
          onOrderSyncResult?.(order.id, syncResult);
        })
        .catch(() => {
          // Handled inside resilient pending order queue
        });

      // Immediately show confirmation modal with guaranteed WhatsApp button, full copy, and cart recovery
      onOrderSuccess({
        order,
        whatsappUrl,
        fullMessage,
        isCompact,
        itemsBackup: items.map((item) => ({ ...item })),
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error al procesar el pedido.';
      setServerError(msg);
      if (scrollContainerRef.current) {
        scrollContainerRef.current.scrollTo({ top: 0, behavior: 'smooth' });
      }
    } finally {
      isSubmittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Finalizar pedido"
      className="fixed inset-0 z-50 overflow-hidden bg-[#592B40]/45 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6 animate-in fade-in duration-200"
    >
      <div 
        className="fixed inset-0" 
        onClick={() => !isSubmitting && onClose()} 
        aria-hidden="true" 
      />

      <div className="relative w-full max-w-2xl bg-[#FFFDFB] rounded-3xl shadow-2xl overflow-hidden border border-[#DEC0CA]/55 z-10 max-h-[90dvh] flex flex-col">
        
        {/* Header */}
        <div className="px-5 sm:px-6 py-4 border-b border-[#DEC0CA]/40 bg-[#FFFDFB] flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <span className="text-[10.5px] sm:text-[11px] uppercase tracking-wider text-[#A84B68] font-semibold block">
              Paso Final · Domicilio Directo
            </span>
            <h2 className="text-base sm:text-lg font-serif-brand font-semibold text-[#592B40] leading-snug">
              Datos de Entrega
            </h2>
          </div>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            aria-label="Cerrar modal"
            className="p-1.5 text-[#7A4E63] hover:text-[#592B40] rounded-full hover:bg-[#F7ECEF] transition-colors disabled:opacity-40 cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Complete Form container covering body & footer */}
        <form onSubmit={handleFinalizeWhatsAppOrder} className="flex-1 flex flex-col overflow-hidden min-h-0">
          {/* Anti-spam honeypot field (invisible to shoppers) */}
          <div className="sr-only" aria-hidden="true">
            <label htmlFor="dulzara-company-website">Sitio web</label>
            <input
              id="dulzara-company-website"
              name="website"
              type="text"
              tabIndex={-1}
              autoComplete="off"
              value={honeypot}
              onChange={(e) => setHoneypot(e.target.value)}
            />
          </div>
          
          {/* Scrollable Form Body */}
          <div ref={scrollContainerRef} className="flex-1 overflow-y-auto p-5 sm:p-7 space-y-5">
            
            {serverError && (
              <div className="p-4 rounded-xl bg-[#FDF0F3] border border-[#A6203F]/30 text-[#A6203F] text-xs flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 text-[#A6203F] shrink-0 mt-0.5" />
                <div>
                  <strong>No fue posible completar el pedido:</strong>
                  <p className="mt-0.5">{serverError}</p>
                </div>
              </div>
            )}

            <div className="space-y-4">
              
              {/* Customer Name */}
              <div>
                <label className="block text-xs font-semibold text-[#592B40] mb-1.5">
                  Nombre y apellido <span className="text-[#A84B68]">*</span>
                </label>
                <input
                  type="text"
                  placeholder="Ej: Sofia Restrepo"
                  value={formData.fullName}
                  onChange={(e) => {
                    setFormData({ ...formData, fullName: e.target.value });
                    if (formErrors.fullName) setFormErrors({ ...formErrors, fullName: '' });
                  }}
                  className={`w-full px-3.5 py-2.5 text-sm text-[#592B40] placeholder:text-[#7A4E63]/70 rounded-xl border bg-[#FFFDFB] focus:outline-none transition-colors ${
                    formErrors.fullName
                      ? 'border-[#A6203F] bg-[#FDF0F3]'
                      : 'border-[#DEC0CA]/60 focus:border-[#A84B68]'
                  }`}
                />
                {formErrors.fullName && (
                  <p className="text-[11px] text-[#A6203F] mt-1 font-medium">{formErrors.fullName}</p>
                )}
              </div>

              {/* Phone (WhatsApp) */}
              <div>
                <label className="block text-xs font-semibold text-[#592B40] mb-1.5">
                  Número de WhatsApp <span className="text-[#A84B68]">*</span>
                </label>
                <div className="relative flex items-center">
                  <span className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-sm text-[#7A4E63] font-medium select-none">
                    +57
                  </span>
                  <input
                    type="tel"
                    placeholder="310 123 4567"
                    value={formData.phone}
                    onChange={(e) => {
                      setFormData({ ...formData, phone: e.target.value });
                      if (formErrors.phone) setFormErrors({ ...formErrors, phone: '' });
                    }}
                    className={`w-full pl-12 pr-3.5 py-2.5 text-sm text-[#592B40] placeholder:text-[#7A4E63]/70 rounded-xl border bg-[#FFFDFB] focus:outline-none transition-colors ${
                      formErrors.phone
                        ? 'border-[#A6203F] bg-[#FDF0F3]'
                        : 'border-[#DEC0CA]/60 focus:border-[#A84B68]'
                    }`}
                  />
                </div>
                {formErrors.phone && (
                  <p className="text-[11px] text-[#A6203F] mt-1 font-medium">{formErrors.phone}</p>
                )}
              </div>

              {/* Direct City Selection: Barranquilla or Soledad */}
              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label className="block text-xs font-semibold text-[#592B40]">
                    Elige tu ciudad <span className="text-[#A84B68]">*</span>
                  </label>
                  <span className="text-[10.5px] text-[#A84B68] font-medium bg-[#F7ECEF] px-2 py-0.5 rounded-full">
                    Toca una opción
                  </span>
                </div>
                <div
                  role="radiogroup"
                  aria-label="Ciudad de entrega"
                  className="relative p-1 rounded-2xl bg-[#F7ECEF] border border-[#DEC0CA]/55 grid grid-cols-2 isolate overflow-hidden"
                >
                  {/* Gliding GPU-accelerated active capsule */}
                  <span
                    aria-hidden="true"
                    className={`pointer-events-none absolute top-1 bottom-1 left-1 w-[calc(50%-4px)] rounded-xl bg-gradient-to-r from-[#BC6480] via-[#A84B68] to-[#913D58] shadow-sm ring-1 ring-white/25 transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform ${
                      formData.city === 'Soledad' ? 'translate-x-full' : 'translate-x-0'
                    }`}
                  />

                  {COVERAGE_CITIES.map((item) => {
                    const isSelected = formData.city === item.city;
                    return (
                      <button
                        key={item.city}
                        type="button"
                        role="radio"
                        aria-checked={isSelected}
                        onClick={() => handleCitySelect(item.city)}
                        className={`relative z-10 py-2.5 px-2.5 rounded-xl cursor-pointer flex items-center justify-center text-center select-none font-semibold transition-colors duration-300 ${
                          isSelected
                            ? 'text-white'
                            : 'text-[#7A4E63] hover:text-[#592B40]'
                        }`}
                      >
                        <span className="inline-flex items-center justify-center gap-1.5">
                          <MapPin
                            className={`w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0 transition-colors duration-300 ${
                              isSelected
                                ? 'text-white'
                                : 'text-[#A84B68]/80'
                            }`}
                          />
                          <span className="text-[13px] sm:text-sm whitespace-nowrap tracking-wide leading-none">
                            {item.city}
                          </span>
                          <span
                            aria-hidden="true"
                            className={`w-2.5 inline-flex items-center justify-center text-[10px] text-[#F7ECEF] font-serif leading-none transition-all duration-300 ease-out will-change-transform ${
                              isSelected
                                ? 'opacity-100 scale-100 rotate-0'
                                : 'opacity-0 scale-50 -rotate-45'
                            }`}
                          >
                            ✦
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </div>
                {formErrors.city && (
                  <p className="text-[11px] text-[#A6203F] mt-1 font-medium">{formErrors.city}</p>
                )}
              </div>

              {/* Address and Neighborhood */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-[#592B40] mb-1.5">
                    Dirección de entrega <span className="text-[#A84B68]">*</span>
                  </label>
                  <input
                    type="text"
                    placeholder="Calle, Carrera, N° de casa o Apto"
                    value={formData.address}
                    onChange={(e) => {
                      setFormData({ ...formData, address: e.target.value });
                      if (formErrors.address) setFormErrors({ ...formErrors, address: '' });
                    }}
                    className={`w-full px-3.5 py-2.5 text-sm text-[#592B40] placeholder:text-[#7A4E63]/70 rounded-xl border bg-[#FFFDFB] focus:outline-none ${
                      formErrors.address
                        ? 'border-[#A6203F] bg-[#FDF0F3]'
                        : 'border-[#DEC0CA]/60 focus:border-[#A84B68]'
                    }`}
                  />
                  {formErrors.address && (
                    <p className="text-[11px] text-[#A6203F] mt-1 font-medium">{formErrors.address}</p>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#592B40] mb-1.5">
                    Barrio <span className="text-[#A84B68]">*</span>
                  </label>
                  <input
                    type="text"
                    list="barrio-suggestions"
                    placeholder={activeCityConfig.placeholderNeighborhood}
                    value={formData.neighborhood}
                    onChange={(e) => {
                      setFormData({ ...formData, neighborhood: e.target.value });
                      if (formErrors.neighborhood) setFormErrors({ ...formErrors, neighborhood: '' });
                    }}
                    className={`w-full px-3.5 py-2.5 text-sm text-[#592B40] placeholder:text-[#7A4E63]/70 rounded-xl border bg-[#FFFDFB] focus:outline-none ${
                      formErrors.neighborhood
                        ? 'border-[#A6203F] bg-[#FDF0F3]'
                        : 'border-[#DEC0CA]/60 focus:border-[#A84B68]'
                    }`}
                  />
                  <datalist id="barrio-suggestions">
                    {activeCityConfig.neighborhoods.map((neighborhood) => (
                      <option key={neighborhood} value={neighborhood} />
                    ))}
                  </datalist>
                  {formErrors.neighborhood && (
                    <p className="text-[11px] text-[#A6203F] mt-1 font-medium">{formErrors.neighborhood}</p>
                  )}
                </div>
              </div>

              {/* Observaciones */}
              <div>
                <label className="block text-xs font-semibold text-[#592B40] mb-1.5">
                  Punto de referencia <span className="text-[#7A4E63] font-normal">(Opcional)</span>
                </label>
                <textarea
                  rows={2}
                  placeholder="Ej: Portería 24h, casa rejas blancas, diagonal al parque..."
                  value={formData.notes || ''}
                  onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                  className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[#DEC0CA]/60 bg-[#FFFDFB] focus:border-[#A84B68] focus:outline-none text-[#592B40] placeholder:text-[#7A4E63]/70 resize-none"
                />
              </div>

            </div>

            {/* Discreet Club Dulzara Code Section (collapsed by default, zero burn) */}
            {onSetClubCode && (
              <div className="space-y-2">
                {parsedClubCode ? (
                  <div
                    data-testid="club-code-badge"
                    className="p-3 rounded-2xl bg-[#E8F3EC] border border-[#215B44]/25 flex items-start justify-between gap-2 text-xs"
                  >
                    <div className="space-y-0.5 min-w-0">
                      <span className="font-semibold text-[#215B44] flex items-center gap-1.5">
                        <Tag className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">
                          {parsedClubCode.label}: <span className="font-mono">{parsedClubCode.code}</span>
                        </span>
                      </span>
                      <p className="text-[11px] text-[#215B44]/85">{parsedClubCode.helperText}</p>
                    </div>
                    {onClearClubCode && (
                      <button
                        type="button"
                        onClick={() => {
                          onClearClubCode();
                          setClubCodeError(null);
                        }}
                        className="text-[11px] font-semibold text-[#A6203F] hover:underline shrink-0 cursor-pointer"
                      >
                        Quitar
                      </button>
                    )}
                  </div>
                ) : !showClubCodeForm ? (
                  <button
                    type="button"
                    data-testid="checkout-club-code-toggle"
                    onClick={() => {
                      setShowClubCodeForm(true);
                      setClubCodeError(null);
                    }}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#A84B68] hover:text-[#8F3B56] transition-colors cursor-pointer"
                  >
                    <Tag className="w-3.5 h-3.5" />
                    <span>¿Tienes un código de Club Dulzara (CANJE-, BESTIE-, DUL-)? (Opcional)</span>
                  </button>
                ) : (
                  <div className="p-3.5 rounded-2xl bg-[#FFFDFB] border border-[#DEC0CA]/55 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#592B40] flex items-center gap-1.5">
                        <Tag className="w-3.5 h-3.5 text-[#A84B68]" />
                        Código Club Dulzara (opcional)
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setShowClubCodeForm(false);
                          setClubCodeError(null);
                        }}
                        className="text-[11px] font-medium text-[#7A4E63] hover:text-[#592B40] cursor-pointer"
                      >
                        Cancelar
                      </button>
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={clubCodeInput}
                        onChange={(e) => {
                          setClubCodeInput(e.target.value.toUpperCase());
                          if (clubCodeError) setClubCodeError(null);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleSaveClubCodeClick();
                          }
                        }}
                        placeholder="Ej: CANJE-XXXX, BESTIE-XXXX o DUL-XXXX"
                        aria-label="Código de Club Dulzara en checkout"
                        className="min-w-0 flex-1 px-3 py-2 text-xs sm:text-sm rounded-xl border border-[#DEC0CA]/60 bg-[#FFFDFB] text-[#592B40] placeholder:text-[#7A4E63]/70 focus:border-[#A84B68] focus:outline-none uppercase font-mono"
                      />
                      <button
                        type="button"
                        onClick={handleSaveClubCodeClick}
                        className="px-4 py-2 rounded-xl bg-[#A84B68] text-white text-xs font-semibold hover:bg-[#8F3B56] shrink-0 cursor-pointer"
                      >
                        Guardar
                      </button>
                    </div>
                    <p className="text-[11px] text-[#7A4E63]">
                      No se quema ahora: se adjunta en tu mensaje de WhatsApp para validarlo al confirmar el pago.
                    </p>
                    {clubCodeError && (
                      <p className="text-[11px] text-[#A6203F] font-medium" role="alert">
                        {clubCodeError}
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Order Summary Inset */}
            <div className="p-4 rounded-2xl bg-[#FBF5F7] border border-[#DEC0CA]/50 space-y-2.5 text-xs">
              <div className="space-y-1.5 pb-2 border-b border-[#DEC0CA]/40 max-h-36 overflow-y-auto pr-1">
                {items.map((item) => {
                  const key = getCartItemKey(item.product.id, item.selectedShade?.id);
                  return (
                    <div
                      key={key}
                      className="flex items-center justify-between gap-2 text-[#592B40]"
                    >
                      <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                        <span className="font-semibold shrink-0">{item.quantity}x</span>
                        <span className="truncate">{item.product.name}</span>
                        {item.selectedShade && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-[#FFFDFB] border border-[#DEC0CA]/55 text-[10px] font-medium shrink-0">
                            <SwatchCircle
                              colorHex={item.selectedShade.colorHex}
                              finish={item.selectedShade.finish}
                              name={item.selectedShade.name}
                              size="xs"
                            />
                            <span>
                              {getVariantLabel(item.product.variantType)}: {item.selectedShade.name}
                            </span>
                          </span>
                        )}
                      </div>
                      <span className="font-semibold tabular-nums shrink-0">
                        {formatCOP(item.product.price * item.quantity)}
                      </span>
                    </div>
                  );
                })}
              </div>

              <div className="flex justify-between text-[#7A4E63]">
                <span>{items.reduce((s, it) => s + it.quantity, 0)} productos en tu orden</span>
                <span className="font-semibold text-[#592B40] tabular-nums">{formatCOP(subtotal)}</span>
              </div>
              <div className="flex justify-between text-[#7A4E63]">
                <span>Domicilio en {formData.city}, Atlántico</span>
                <span className="tabular-nums" data-testid="checkout-shipping-value">
                  {shippingCost === 0 ? (
                    <strong className="text-[#215B44] bg-[#E8F3EC] px-2 py-0.5 rounded-full">¡GRATIS!</strong>
                  ) : (
                    <span className="text-[#592B40] font-medium">{formatCOP(shippingCost)}</span>
                  )}
                </span>
              </div>
              {!pricing.qualifiesFreeShipping && pricing.freeShippingRemaining > 0 && (
                <div className="flex items-center gap-1.5 text-[11px] text-[#7A4E63] pt-0.5">
                  <Truck className="w-3.5 h-3.5 text-[#A84B68] shrink-0" />
                  <span>
                    Te faltan <strong className="text-[#A84B68] tabular-nums">{formatCOP(pricing.freeShippingRemaining)}</strong> netos para envío gratis
                  </span>
                </div>
              )}
              <div className="pt-2 border-t border-[#DEC0CA]/45 flex justify-between text-base font-bold text-[#592B40]">
                <span>Total Estimado</span>
                <span className="text-[#A84B68] tabular-nums" data-testid="checkout-total-value">{formatCOP(estimatedTotal)}</span>
              </div>
              {estimatedDulzipuntos > 0 && (
                <div
                  data-testid="checkout-dulzipuntos-banner"
                  className="pt-2 border-t border-[#DEC0CA]/40 flex items-center gap-1.5 text-[11px] text-[#592B40]"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#A84B68] shrink-0" aria-hidden="true" />
                  <span>
                    Con este pedido sumarías aprox.{' '}
                    <strong className="tabular-nums text-[#A84B68]">{estimatedDulzipuntos} Dulzipuntos</strong>{' '}
                    al confirmar tu compra en{' '}
                    <a
                      href={CLUB_DULZARA_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() =>
                        trackClubDulzaraClick({
                          cart_value_cop: pricing.merchandiseNet,
                          source_location: 'checkout_modal',
                        })
                      }
                      className="font-semibold text-[#A84B68] underline underline-offset-2 hover:text-[#8F3B56]"
                    >
                      Club Dulzara ♡
                    </a>
                  </span>
                </div>
              )}
            </div>

            <div className="flex items-center gap-2 text-xs text-[#7A4E63]">
              <ShieldCheck className="w-4 h-4 text-[#A84B68] shrink-0" />
              <span>La disponibilidad y el precio final serán confirmados por Dulzara con el catálogo oficial.</span>
            </div>

          </div>

          {/* Footer with Whatsapp Button inside form */}
          <div className="p-5 border-t border-[#DEC0CA]/40 bg-[#FBF5F7] space-y-2 shrink-0">
            {validationAlert && (
              <div className="p-2.5 rounded-xl bg-[#FDF0F3] border border-[#A6203F]/30 text-[#A6203F] text-xs flex items-center gap-2 animate-in fade-in">
                <AlertCircle className="w-4 h-4 text-[#A6203F] shrink-0" />
                <span className="font-medium">{validationAlert}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={isSubmitting}
              className="btn-dulzara-whatsapp w-full py-4 px-6 font-semibold text-sm sm:text-base rounded-full shadow-md hover:shadow-lg flex items-center justify-center gap-2.5 active:scale-98 disabled:opacity-60 cursor-pointer"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-5 h-5 animate-spin shrink-0" />
                  <span className="leading-none">PROCESANDO TU PEDIDO...</span>
                </>
              ) : (
                <>
                  <MessageCircle className="w-5 h-5 fill-white text-[#215B44] shrink-0" />
                  <span className="leading-none">FINALIZAR PEDIDO POR WHATSAPP</span>
                </>
              )}
            </button>

            <p className="text-[11px] text-center text-[#7A4E63]">
              Al presionar este botón se abrirá WhatsApp con tu resumen estimado para confirmar disponibilidad, precio y entrega con Dulzara (+{settings.whatsappNumber}).
            </p>
          </div>

        </form>

      </div>
    </div>
  );
};
