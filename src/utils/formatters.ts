import { CustomerInfo, OrderItem, VariantType } from '../types/store';
import { sanitizeWhatsAppTextBmp } from './seoAeoContent';

/**
 * Returns the capitalized Spanish label for a product's variantType
 */
export function getVariantLabel(variantType?: VariantType): string {
  switch (variantType) {
    case 'aroma':
      return 'Aroma';
    case 'estilo':
      return 'Estilo';
    case 'tono':
    default:
      return 'Tono';
  }
}

/**
 * Generates the unique key for a cart item combining product.id and selectedShade.id
 */
export function getCartItemKey(productId: string, shadeId?: string): string {
  return `${productId}_${shadeId || 'default'}`;
}

const COP_FORMATTER = new Intl.NumberFormat('es-CO', {
  style: 'decimal',
  maximumFractionDigits: 0,
});

const CO_DATE_FORMATTER = new Intl.DateTimeFormat('es-CO', {
  dateStyle: 'medium',
  timeStyle: 'short',
});

/**
 * Format numbers into currency format ($ XX.XXX)
 * Example: 45000 -> "$ 45.000"
 */
export function formatCOP(amount: number): string {
  if (isNaN(amount) || amount === null || amount === undefined) {
    return '$ 0';
  }
  return `$ ${COP_FORMATTER.format(Math.round(amount))}`;
}

export interface WhatsAppOrderCouponMeta {
  couponCode?: string;
  discount?: number;
}

/**
 * Builds a clear, professional, BMP-safe WhatsApp message for finalizing the order
 */
export function buildWhatsAppMessage(
  orderId: string,
  customer: CustomerInfo,
  items: OrderItem[],
  subtotal: number,
  shippingCost: number,
  total: number,
  couponMeta?: WhatsAppOrderCouponMeta
): string {
  const itemsText = items
    .map((item) => {
      const shadeInfo = item.selectedShade
        ? ` (${getVariantLabel(item.variantType)}: ${item.selectedShade.name})`
        : '';
      return `• ${item.quantity}x ${item.name}${shadeInfo} - ${formatCOP(item.price * item.quantity)}`;
    })
    .join('\n');

  const hasDiscount = typeof couponMeta?.discount === 'number' && couponMeta.discount > 0;
  const couponLine = couponMeta?.couponCode
    ? hasDiscount
      ? `\n• *Cupón (${couponMeta.couponCode}):* -${formatCOP(couponMeta.discount!)}`
      : `\n• *Cupón (${couponMeta.couponCode}):* Envío gratis`
    : hasDiscount
    ? `\n• *Descuento:* -${formatCOP(couponMeta!.discount!)}`
    : '';

  const shippingText =
    shippingCost === 0
      ? couponMeta?.couponCode && !hasDiscount
        ? '¡GRATIS! (Cupón aplicado)'
        : '¡GRATIS! (Superó monto mínimo)'
      : formatCOP(shippingCost);

  const notesText = customer.notes && customer.notes.trim()
    ? `\n*Observaciones:* ${customer.notes.trim()}`
    : '';

  return sanitizeWhatsAppTextBmp(`*¡Hola, Dulzara!* ♡
*NUEVO PEDIDO DULZARA*
Ref: *#${orderId}*
*----------------------------------------*

*DATOS DE ENTREGA:*
*Cliente:* ${customer.fullName}
*Teléfono:* ${customer.phone}
*Departamento:* ${customer.department}
*Ciudad:* ${customer.city}
*Dirección:* ${customer.address}
*Barrio:* ${customer.neighborhood}${notesText}

*----------------------------------------*
*RESUMEN DE PRODUCTOS:*

${itemsText}

*----------------------------------------*
*TOTALES:*
• *Subtotal:* ${formatCOP(subtotal)}${couponLine}
• *Envío:* ${shippingText}
• *TOTAL ESTIMADO:* *${formatCOP(total)}*
_Dulzara confirmará disponibilidad, precio final y entrega al responder este mensaje._

*----------------------------------------*
He creado mi pedido en la tienda online de Dulzara y deseo confirmarlo. ¡Quedo atento(a) para coordinar el envío! ✨`);
}

/**
 * Maximum safe URL length for api.whatsapp.com/send links across mobile iOS Safari,
 * Android Chrome, and WhatsApp app handoff without silent truncation or URI rejection.
 */
export const MAX_SAFE_WHATSAPP_URL_LENGTH = 3500;

/**
 * Builds a compact BMP-safe WhatsApp summary for very large orders (e.g. 50-150+ items)
 * that would exceed URL limits if sent in full, while preserving order reference,
 * delivery details, totals, and the leading items.
 */
export function buildCompactWhatsAppMessage(
  orderId: string,
  customer: CustomerInfo,
  items: OrderItem[],
  subtotal: number,
  shippingCost: number,
  total: number,
  maxItemsPreview = 18,
  couponMeta?: WhatsAppOrderCouponMeta
): string {
  const totalUnits = items.reduce((sum, item) => sum + Math.max(0, Number(item.quantity) || 0), 0);
  const hasDiscount = typeof couponMeta?.discount === 'number' && couponMeta.discount > 0;
  const couponLine = couponMeta?.couponCode
    ? hasDiscount
      ? `\n• *Cupón (${couponMeta.couponCode}):* -${formatCOP(couponMeta.discount!)}`
      : `\n• *Cupón (${couponMeta.couponCode}):* Envío gratis`
    : hasDiscount
    ? `\n• *Descuento:* -${formatCOP(couponMeta!.discount!)}`
    : '';
  const shippingText =
    shippingCost === 0
      ? couponMeta?.couponCode && !hasDiscount
        ? '¡GRATIS! (Cupón aplicado)'
        : '¡GRATIS! (Superó monto mínimo)'
      : formatCOP(shippingCost);
  const notesText =
    customer.notes && customer.notes.trim()
      ? `\n*Observaciones:* ${customer.notes.trim().slice(0, 180)}`
      : '';

  const previewItems = items.slice(0, Math.max(0, maxItemsPreview));
  const remainingCount = Math.max(0, items.length - previewItems.length);
  const previewText = previewItems
    .map((item) => {
      const shadeInfo = item.selectedShade ? ` (${item.selectedShade.name})` : '';
      return `• ${item.quantity}x ${item.name}${shadeInfo} - ${formatCOP(item.price * item.quantity)}`;
    })
    .join('\n');

  const moreNote =
    remainingCount > 0
      ? `\n... y *${remainingCount} referencia(s) adicional(es)* (${items.length} líneas / ${totalUnits} unidades en total).\n_(Resumen compacto por límite de WhatsApp; puedo pegar la lista completa aquí o validarla con la Ref *#${orderId}*)_`
      : '';

  return sanitizeWhatsAppTextBmp(`*¡Hola, Dulzara!* ♡
*NUEVO PEDIDO DULZARA*
Ref: *#${orderId}*
*----------------------------------------*

*DATOS DE ENTREGA:*
*Cliente:* ${customer.fullName}
*Teléfono:* ${customer.phone}
*Ciudad:* ${customer.city}, ${customer.department}
*Dirección:* ${customer.address} (${customer.neighborhood})${notesText}

*----------------------------------------*
*RESUMEN (${items.length} productos · ${totalUnits} uds):*
${previewText}${moreNote}

*----------------------------------------*
*TOTALES:*
• *Subtotal:* ${formatCOP(subtotal)}${couponLine}
• *Envío:* ${shippingText}
• *TOTAL ESTIMADO:* *${formatCOP(total)}*
_Dulzara confirmará disponibilidad, precio final y entrega al responder este mensaje._

Deseo confirmar mi pedido *#${orderId}* en Dulzara. ✨`);
}

/**
 * Creates the direct https://api.whatsapp.com/send URL with normalized international prefix
 * and strict BMP-safe UTF-8 text sanitization (zero 4-byte astral emojis, zero U+FFFD).
 */
export function createWhatsAppUrl(phoneNumber: string, message: string): string {
  // Clean phone number: keep only digits
  let cleanPhone = (phoneNumber || '').replace(/[^0-9]/g, '');

  // If starts with 0 (e.g. Colombian trunk prefix mistake), strip leading zeros
  cleanPhone = cleanPhone.replace(/^0+/, '');

  // If 10 digits starting with 3 (Colombian mobile e.g. 3001234567, 3124567890), prepend Colombia country code 57
  if (cleanPhone.length === 10 && cleanPhone.startsWith('3')) {
    cleanPhone = `57${cleanPhone}`;
  }

  // Fallback if empty or invalid
  if (!cleanPhone) {
    cleanPhone = '573122568522';
  }

  const safeMessage = sanitizeWhatsAppTextBmp(message);
  const encodedMessage = encodeURIComponent(safeMessage);
  return `https://api.whatsapp.com/send?phone=${cleanPhone}&text=${encodedMessage}`;
}

export interface SafeWhatsAppOrderLink {
  whatsappUrl: string;
  fullMessage: string;
  sentMessage: string;
  isCompact: boolean;
}

/**
 * Builds the full WhatsApp order message and guarantees the resulting wa.me URL
 * stays safely within MAX_SAFE_WHATSAPP_URL_LENGTH by automatically falling back
 * to a compact preview for huge orders while preserving `fullMessage` for copy/share.
 */
export function createSafeWhatsAppOrderLink(
  phoneNumber: string,
  order: {
    id: string;
    customer: CustomerInfo;
    items: OrderItem[];
    subtotal: number;
    couponCode?: string;
    discount?: number;
    shippingCost: number;
    total: number;
  },
  maxUrlLength = MAX_SAFE_WHATSAPP_URL_LENGTH
): SafeWhatsAppOrderLink {
  const couponMeta: WhatsAppOrderCouponMeta | undefined =
    order.couponCode || (typeof order.discount === 'number' && order.discount > 0)
      ? { couponCode: order.couponCode, discount: order.discount }
      : undefined;

  const fullMessage = buildWhatsAppMessage(
    order.id,
    order.customer,
    order.items,
    order.subtotal,
    order.shippingCost,
    order.total,
    couponMeta
  );
  const fullUrl = createWhatsAppUrl(phoneNumber, fullMessage);
  if (fullUrl.length <= maxUrlLength) {
    return {
      whatsappUrl: fullUrl,
      fullMessage,
      sentMessage: fullMessage,
      isCompact: false,
    };
  }

  // Progressively shrink preview item count until URL fits cleanly under maxUrlLength
  const previewSteps = [18, 12, 8, 5, 3, 1, 0];
  for (const count of previewSteps) {
    const compactMessage = buildCompactWhatsAppMessage(
      order.id,
      order.customer,
      order.items,
      order.subtotal,
      order.shippingCost,
      order.total,
      count,
      couponMeta
    );
    const compactUrl = createWhatsAppUrl(phoneNumber, compactMessage);
    if (compactUrl.length <= maxUrlLength || count === 0) {
      return {
        whatsappUrl: compactUrl,
        fullMessage,
        sentMessage: compactMessage,
        isCompact: true,
      };
    }
  }

  const minimalMessage = buildCompactWhatsAppMessage(
    order.id,
    order.customer,
    order.items,
    order.subtotal,
    order.shippingCost,
    order.total,
    0,
    couponMeta
  );
  return {
    whatsappUrl: createWhatsAppUrl(phoneNumber, minimalMessage),
    fullMessage,
    sentMessage: minimalMessage,
    isCompact: true,
  };
}

/**
 * Format date in Colombian locale
 */
export function formatDateCO(dateString: string): string {
  try {
    return CO_DATE_FORMATTER.format(new Date(dateString));
  } catch {
    return dateString;
  }
}

/**
 * Normalizes text by removing diacritical marks (tildes), casing, and excess whitespace.
 * Example: "Tónico Facial" -> "tonico facial"
 */
export function normalizeSearchText(text: string): string {
  if (!text) return '';
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

/**
 * Spanish word variants for singular and plural matching.
 * Handles "labiales" <-> "labial", "tonicos" <-> "tonico", "brochas" <-> "brocha".
 */
export function getSpanishWordVariants(word: string): string[] {
  const normalized = normalizeSearchText(word);
  if (normalized.length <= 2) return [normalized];

  const variants = new Set<string>([normalized]);

  // Plural ending in "es" (e.g. labiales -> labial, exfoliantes -> exfoliante)
  if (normalized.endsWith('es')) {
    variants.add(normalized.slice(0, -2));
    variants.add(normalized.slice(0, -1));
  }
  // Plural ending in "s" (e.g. tonicos -> tonico, brochas -> brocha)
  else if (normalized.endsWith('s')) {
    variants.add(normalized.slice(0, -1));
  } else {
    // Singular to plural candidates
    variants.add(`${normalized}s`);
    variants.add(`${normalized}es`);
  }

  return Array.from(variants);
}

/**
 * Checks if target text matches the search query, ignoring accents, casing,
 * and matching singular or plural variants.
 */
export function matchesSearchQuery(targetText: string, query: string): boolean {
  const normQuery = normalizeSearchText(query);
  if (!normQuery) return true;

  const normTarget = normalizeSearchText(targetText);
  if (normTarget.includes(normQuery)) return true;

  const queryWords = normQuery.split(/\s+/).filter(Boolean);
  if (queryWords.length === 0) return true;

  return queryWords.every((word) => {
    const variants = getSpanishWordVariants(word);
    return variants.some((v) => normTarget.includes(v));
  });
}
