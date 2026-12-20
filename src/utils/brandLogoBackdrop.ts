import { useEffect, useState } from 'react';

export type BrandLogoBackdropMode =
  | 'solid'
  | 'transparent-dark-ink'
  | 'transparent-light-ink'
  | 'ambient-bleed'
  | 'fallback';

export interface BrandLogoBackdrop {
  backgroundColor: string;
  mode: BrandLogoBackdropMode;
  isDark: boolean;
}

const DEFAULT_BACKDROP: BrandLogoBackdrop = {
  backgroundColor: '#FFFFFF',
  mode: 'fallback',
  isDark: false,
};

const DARK_VELVET_BACKDROP: BrandLogoBackdrop = {
  backgroundColor: '#4A2334',
  mode: 'transparent-light-ink',
  isDark: true,
};

const STORAGE_KEY = 'dulzara_brand_logo_backdrops_v1';
const MAX_CACHE_ENTRIES = 80;

const memoryCache = new Map<string, BrandLogoBackdrop>();
const inflightProbes = new Map<string, Promise<BrandLogoBackdrop>>();
let hasHydratedStorage = false;

function hydrateCacheFromSession(): void {
  if (hasHydratedStorage || typeof window === 'undefined') return;
  hasHydratedStorage = true;
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, BrandLogoBackdrop>;
    if (!parsed || typeof parsed !== 'object') return;
    for (const [url, value] of Object.entries(parsed)) {
      if (
        value &&
        typeof value.backgroundColor === 'string' &&
        typeof value.mode === 'string' &&
        typeof value.isDark === 'boolean'
      ) {
        memoryCache.set(url, value);
      }
    }
  } catch {
    // Ignore storage access or JSON parse issues
  }
}

function persistCacheToSession(): void {
  if (typeof window === 'undefined') return;
  try {
    const entries = Array.from(memoryCache.entries()).slice(-MAX_CACHE_ENTRIES);
    const payload: Record<string, BrandLogoBackdrop> = {};
    for (const [url, value] of entries) {
      payload[url] = value;
    }
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore quota or privacy-mode storage errors
  }
}

function toHex(r: number, g: number, b: number): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((n) => n.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  );
}

function computeLuminance(r: number, g: number, b: number): number {
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

function median(values: number[]): number {
  if (values.length === 0) return 255;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? Math.round((sorted[mid - 1] + sorted[mid]) / 2)
    : sorted[mid];
}

function analyzeImageElement(img: HTMLImageElement): BrandLogoBackdrop {
  const naturalWidth = img.naturalWidth || img.width;
  const naturalHeight = img.naturalHeight || img.height;
  if (!naturalWidth || !naturalHeight) return DEFAULT_BACKDROP;

  const maxDim = 64;
  const scale = Math.min(1, maxDim / Math.max(naturalWidth, naturalHeight));
  const width = Math.max(8, Math.round(naturalWidth * scale));
  const height = Math.max(8, Math.round(naturalHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return DEFAULT_BACKDROP;

  ctx.clearRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);

  let data: Uint8ClampedArray;
  try {
    data = ctx.getImageData(0, 0, width, height).data;
  } catch {
    // Tainted canvas (non-CORS host) -> crisp pure white studio fallback
    return DEFAULT_BACKDROP;
  }

  // Sample outer 2-pixel border ring to determine the logo's native canvas background
  const borderDepth = Math.max(1, Math.min(2, Math.floor(Math.min(width, height) / 8)));
  let totalBorderPixels = 0;
  let transparentBorderPixels = 0;
  const opaqueBorderPixels: Array<[number, number, number]> = [];

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const isBorder =
        x < borderDepth ||
        x >= width - borderDepth ||
        y < borderDepth ||
        y >= height - borderDepth;
      if (!isBorder) continue;

      totalBorderPixels++;
      const idx = (y * width + x) * 4;
      const a = data[idx + 3];
      if (a < 210) {
        transparentBorderPixels++;
      } else {
        opaqueBorderPixels.push([data[idx], data[idx + 1], data[idx + 2]]);
      }
    }
  }

  if (totalBorderPixels === 0) return DEFAULT_BACKDROP;

  // Case 1: Transparent PNG / WebP logo
  const transparentRatio = transparentBorderPixels / totalBorderPixels;
  if (transparentRatio >= 0.35) {
    let lumSum = 0;
    let opaqueCount = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] >= 180) {
        lumSum += computeLuminance(data[i], data[i + 1], data[i + 2]);
        opaqueCount++;
      }
    }
    const avgInkLuminance = opaqueCount > 0 ? lumSum / opaqueCount : 0.2;
    if (avgInkLuminance > 0.8) {
      return DARK_VELVET_BACKDROP;
    }
    return {
      backgroundColor: '#FFFFFF',
      mode: 'transparent-dark-ink',
      isDark: false,
    };
  }

  // Case 2: Opaque logo — check if border forms a uniform solid background color
  if (opaqueBorderPixels.length === 0) return DEFAULT_BACKDROP;

  const medR = median(opaqueBorderPixels.map((p) => p[0]));
  const medG = median(opaqueBorderPixels.map((p) => p[1]));
  const medB = median(opaqueBorderPixels.map((p) => p[2]));

  let matchingBorderPixels = 0;
  for (const [r, g, b] of opaqueBorderPixels) {
    const maxChannelDiff = Math.max(
      Math.abs(r - medR),
      Math.abs(g - medG),
      Math.abs(b - medB)
    );
    if (maxChannelDiff <= 28) {
      matchingBorderPixels++;
    }
  }

  const uniformityRatio = matchingBorderPixels / opaqueBorderPixels.length;
  const luminance = computeLuminance(medR, medG, medB);

  if (uniformityRatio >= 0.72) {
    // Snap near-pure white compression artifacts (#FCFCFC-#FEFEFE) to exact #FFFFFF
    const isNearPureWhite = medR >= 249 && medG >= 249 && medB >= 249;
    const backgroundColor = isNearPureWhite ? '#FFFFFF' : toHex(medR, medG, medB);
    return {
      backgroundColor,
      mode: 'solid',
      isDark: luminance < 0.38,
    };
  }

  // Case 3: Gradient / photographic / textured brand logo — use ambient edge-bleed
  return {
    backgroundColor: toHex(medR, medG, medB),
    mode: 'ambient-bleed',
    isDark: luminance < 0.42,
  };
}

export function probeBrandLogoBackdrop(logoUrl: string): Promise<BrandLogoBackdrop> {
  const normalizedUrl = (logoUrl || '').trim();
  if (!normalizedUrl || typeof window === 'undefined') {
    return Promise.resolve(DEFAULT_BACKDROP);
  }

  hydrateCacheFromSession();

  const cached = memoryCache.get(normalizedUrl);
  if (cached) {
    return Promise.resolve(cached);
  }

  const pending = inflightProbes.get(normalizedUrl);
  if (pending) {
    return pending;
  }

  const probePromise = new Promise<BrandLogoBackdrop>((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';

    let settled = false;
    const finish = (result: BrandLogoBackdrop) => {
      if (settled) return;
      settled = true;
      memoryCache.set(normalizedUrl, result);
      persistCacheToSession();
      inflightProbes.delete(normalizedUrl);
      resolve(result);
    };

    const timeoutId = window.setTimeout(() => finish(DEFAULT_BACKDROP), 4000);

    img.onload = () => {
      window.clearTimeout(timeoutId);
      finish(analyzeImageElement(img));
    };

    img.onerror = () => {
      window.clearTimeout(timeoutId);
      finish(DEFAULT_BACKDROP);
    };

    img.src = normalizedUrl;
  });

  inflightProbes.set(normalizedUrl, probePromise);
  return probePromise;
}

export function useBrandLogoBackdrop(logoUrl: string): BrandLogoBackdrop {
  const normalizedUrl = (logoUrl || '').trim();

  const [backdrop, setBackdrop] = useState<BrandLogoBackdrop>(() => {
    hydrateCacheFromSession();
    return memoryCache.get(normalizedUrl) || DEFAULT_BACKDROP;
  });

  useEffect(() => {
    if (!normalizedUrl) {
      setBackdrop(DEFAULT_BACKDROP);
      return;
    }

    hydrateCacheFromSession();
    const cached = memoryCache.get(normalizedUrl);
    if (cached) {
      setBackdrop(cached);
      return;
    }

    let cancelled = false;
    probeBrandLogoBackdrop(normalizedUrl).then((result) => {
      if (!cancelled) {
        setBackdrop(result);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [normalizedUrl]);

  return backdrop;
}
