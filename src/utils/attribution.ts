import type { OrderAttribution } from '../types/store';

export const ATTRIBUTION_STORAGE_KEY = 'dulzara_attribution_v1';
export const ATTRIBUTION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

interface StoredAttributionEnvelope {
  capturedAt: number;
  data: OrderAttribution;
}

function cleanParam(val: string | null | undefined): string | undefined {
  if (!val) return undefined;
  const trimmed = val.trim().slice(0, 100);
  return trimmed ? trimmed : undefined;
}

function readEnvelope(nowMs = Date.now()): StoredAttributionEnvelope | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(ATTRIBUTION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredAttributionEnvelope>;
    if (
      !parsed ||
      typeof parsed.capturedAt !== 'number' ||
      !parsed.data ||
      typeof parsed.data !== 'object'
    ) {
      return null;
    }
    if (nowMs - parsed.capturedAt > ATTRIBUTION_TTL_MS) {
      localStorage.removeItem(ATTRIBUTION_STORAGE_KEY);
      return null;
    }
    return {
      capturedAt: parsed.capturedAt,
      data: parsed.data,
    };
  } catch {
    return null;
  }
}

function writeEnvelope(envelope: StoredAttributionEnvelope): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(ATTRIBUTION_STORAGE_KEY, JSON.stringify(envelope));
  } catch {
    // Ignore restricted/private-mode storage failures
  }
}

/**
 * Captures first-touch UTM parameters, TikTok/Meta click ID presence booleans,
 * and optional `/promo/:slug` landing slug into localStorage for 7 days.
 */
export function captureAttributionFromUrl(
  search?: string,
  pathname?: string,
  nowMs = Date.now()
): OrderAttribution | null {
  const effectiveSearch =
    search !== undefined
      ? search
      : typeof window !== 'undefined'
      ? window.location.search
      : '';
  const effectivePath =
    pathname !== undefined
      ? pathname
      : typeof window !== 'undefined'
      ? window.location.pathname
      : '';

  const params = new URLSearchParams(effectiveSearch);
  const utmSource = cleanParam(params.get('utm_source'));
  const utmMedium = cleanParam(params.get('utm_medium'));
  const utmCampaign = cleanParam(params.get('utm_campaign'));
  const utmContent = cleanParam(params.get('utm_content'));
  const hasTtclid = Boolean(cleanParam(params.get('ttclid')));
  const hasFbclid = Boolean(cleanParam(params.get('fbclid')));

  const promoMatch = effectivePath.match(/^\/promo\/([a-z0-9]+(?:-[a-z0-9]+)*)\/?$/i);
  const landingSlug = promoMatch ? cleanParam(promoMatch[1].toLowerCase()) : undefined;

  const incoming: OrderAttribution = {
    ...(utmSource ? { utmSource } : {}),
    ...(utmMedium ? { utmMedium } : {}),
    ...(utmCampaign ? { utmCampaign } : {}),
    ...(utmContent ? { utmContent } : {}),
    ...(hasTtclid ? { hasTtclid: true } : {}),
    ...(hasFbclid ? { hasFbclid: true } : {}),
    ...(landingSlug ? { landingSlug } : {}),
  };

  const existing = readEnvelope(nowMs);
  if (existing) {
    // First-touch preservation: keep original UTMs, only enrich landingSlug if newly visited
    if (landingSlug && !existing.data.landingSlug) {
      const merged: OrderAttribution = { ...existing.data, landingSlug };
      writeEnvelope({ capturedAt: existing.capturedAt, data: merged });
      return merged;
    }
    return existing.data;
  }

  if (Object.keys(incoming).length === 0) {
    return null;
  }

  writeEnvelope({ capturedAt: nowMs, data: incoming });
  return incoming;
}

/**
 * Records a promo landing slug into stored attribution (preserving existing first-touch UTMs).
 */
export function recordLandingAttribution(
  slug: string,
  nowMs = Date.now()
): OrderAttribution | null {
  const cleanSlug = cleanParam(slug.toLowerCase());
  if (!cleanSlug) return getStoredAttribution(nowMs);
  const existing = readEnvelope(nowMs);
  const merged: OrderAttribution = {
    ...(existing?.data || {}),
    landingSlug: cleanSlug,
  };
  writeEnvelope({
    capturedAt: existing?.capturedAt ?? nowMs,
    data: merged,
  });
  return merged;
}

export function getStoredAttribution(nowMs = Date.now()): OrderAttribution | null {
  return readEnvelope(nowMs)?.data ?? null;
}
