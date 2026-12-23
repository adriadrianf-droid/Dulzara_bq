/**
 * Lightweight, optional GA4 event helper for Dulzara conversion & AEO tracking.
 *
 * - 100% no-op if `window.gtag` is not loaded (0 errors, 0 external scripts, 0 CSP impact).
 * - Never transmits PII (no customer names, phone numbers, addresses, or emails).
 */

import { BRAND_CANONICAL_NAME } from './seoAeoContent';

type GtagFunction = (
  command: 'event',
  eventName: string,
  params?: Record<string, string | number | boolean>
) => void;

interface WindowWithGtag extends Window {
  gtag?: GtagFunction;
}

export interface DulzaraAnalyticsPayload {
  item_category?: string;
  cart_value_cop?: number;
  hub_slug?: string;
  source_location?: string;
}

function getCurrentPagePath(): string {
  if (typeof window === 'undefined') return '/';
  try {
    return window.location.pathname || '/';
  } catch {
    return '/';
  }
}

function emitGa4Event(eventName: string, payload?: DulzaraAnalyticsPayload): void {
  if (typeof window === 'undefined') return;
  const gtag = (window as WindowWithGtag).gtag;
  if (typeof gtag !== 'function') return;

  try {
    const cleanParams: Record<string, string | number | boolean> = {
      page_path: getCurrentPagePath(),
      brand_name: BRAND_CANONICAL_NAME,
    };

    if (payload?.item_category) {
      cleanParams.item_category = String(payload.item_category).slice(0, 80);
    }
    if (
      typeof payload?.cart_value_cop === 'number' &&
      Number.isFinite(payload.cart_value_cop) &&
      payload.cart_value_cop >= 0
    ) {
      cleanParams.cart_value_cop = Math.round(payload.cart_value_cop);
    }
    if (payload?.hub_slug) {
      cleanParams.hub_slug = String(payload.hub_slug).slice(0, 80);
    }
    if (payload?.source_location) {
      cleanParams.source_location = String(payload.source_location).slice(0, 60);
    }

    gtag('event', eventName, cleanParams);
  } catch {
    // Non-blocking analytics
  }
}

export function trackWhatsappOrderClick(payload?: DulzaraAnalyticsPayload): void {
  emitGa4Event('whatsapp_order_click', payload);
}

export function trackWhatsappAdviceClick(payload?: DulzaraAnalyticsPayload): void {
  emitGa4Event('whatsapp_advice_click', payload);
}

export function trackClubDulzaraClick(payload?: DulzaraAnalyticsPayload): void {
  emitGa4Event('club_dulzara_click', payload);
}

export function trackAeoHubProductClick(payload?: DulzaraAnalyticsPayload): void {
  emitGa4Event('aeo_hub_product_click', payload);
}
