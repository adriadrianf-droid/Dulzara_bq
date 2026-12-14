/**
 * Cloud image storage & optimization utility (Cloudinary Unsigned Upload Preset).
 *
 * Keeps heavy image binaries OUT of Firestore documents so Firestore Enterprise Edition
 * Read Units (billed per 4 KiB tranche) drop by ~8x while images load faster via CDN.
 *
 * Requires public browser-safe env vars (NO private API secret):
 * - VITE_CLOUDINARY_CLOUD_NAME
 * - VITE_CLOUDINARY_UPLOAD_PRESET
 */

const VITE_ENV = (import.meta as { env?: Record<string, string | undefined> }).env || {};

const CLOUDINARY_CLOUD_NAME = String(
  VITE_ENV.VITE_CLOUDINARY_CLOUD_NAME || 'zthp0ulb'
).trim();
const CLOUDINARY_UPLOAD_PRESET = String(
  VITE_ENV.VITE_CLOUDINARY_UPLOAD_PRESET || 'dulzara'
).trim();

export function isCloudinaryConfigured(): boolean {
  return Boolean(CLOUDINARY_CLOUD_NAME && CLOUDINARY_UPLOAD_PRESET);
}

export function getCloudinaryConfigSummary(): {
  configured: boolean;
  cloudName: string;
  uploadPreset: string;
} {
  return {
    configured: isCloudinaryConfigured(),
    cloudName: CLOUDINARY_CLOUD_NAME,
    uploadPreset: CLOUDINARY_UPLOAD_PRESET,
  };
}

export function isBase64DataUrl(value: string | undefined | null): boolean {
  return typeof value === 'string' && value.trim().startsWith('data:image/');
}

export type CloudinaryImagePreset = 'thumb' | 'card' | 'detail' | 'hero';

const CLOUDINARY_PRESET_CONFIG: Record<
  CloudinaryImagePreset,
  { widths: number[]; defaultWidth: number; quality: string; sizes: string }
> = {
  thumb: {
    widths: [160, 320],
    defaultWidth: 240,
    quality: 'q_auto:eco',
    sizes: '(max-width: 640px) 80px, 120px',
  },
  card: {
    widths: [320, 480, 640],
    defaultWidth: 480,
    quality: 'q_auto:eco',
    sizes: '(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 240px',
  },
  detail: {
    widths: [480, 800, 1200],
    defaultWidth: 800,
    quality: 'q_auto:good',
    sizes: '(max-width: 768px) 100vw, 600px',
  },
  hero: {
    widths: [640, 1024, 1440],
    defaultWidth: 1024,
    quality: 'q_auto:good',
    sizes: '(max-width: 768px) 100vw, 45vw',
  },
};

function isCloudinaryTransformSegment(segment: string): boolean {
  if (!segment || /^v\d+$/.test(segment)) return false;
  return /^(f_|q_|w_|h_|c_|g_|dpr_|e_|b_|ar_|t_)/.test(segment) || segment.includes(',');
}

function buildCloudinaryVariantUrl(
  prefix: string,
  assetPath: string,
  width: number,
  quality: string
): string {
  return `${prefix}/image/upload/f_auto,${quality},c_limit,w_${width}/${assetPath}`;
}

/**
 * Generates responsive `src`, `srcSet`, and `sizes` for Cloudinary images using
 * automatic format (`f_auto`), eco/good adaptive quality, and exact viewport widths.
 * Non-Cloudinary URLs are returned untouched.
 */
export function getResponsiveCloudinaryImage(
  url: string | undefined | null,
  preset: CloudinaryImagePreset = 'card'
): { src: string; srcSet?: string; sizes?: string } {
  const trimmed = String(url || '').trim();
  if (!trimmed) return { src: '' };

  const normalized = trimmed.startsWith('http://res.cloudinary.com/')
    ? `https://${trimmed.slice('http://'.length)}`
    : trimmed;

  const marker = '/image/upload/';
  const markerIdx = normalized.indexOf(marker);
  if (
    markerIdx === -1 ||
    !normalized.startsWith('https://res.cloudinary.com/')
  ) {
    return { src: normalized };
  }

  const prefix = normalized.slice(0, markerIdx);
  const rest = normalized.slice(markerIdx + marker.length);
  const segments = rest.split('/').filter(Boolean);
  if (segments.length === 0) return { src: normalized };

  // Strip a leading transformation segment if present so transforms are never duplicated
  const assetSegments = isCloudinaryTransformSegment(segments[0])
    ? segments.slice(1)
    : segments;
  if (assetSegments.length === 0) return { src: normalized };

  const assetPath = assetSegments.join('/');
  const cfg = CLOUDINARY_PRESET_CONFIG[preset] || CLOUDINARY_PRESET_CONFIG.card;

  const src = buildCloudinaryVariantUrl(prefix, assetPath, cfg.defaultWidth, cfg.quality);
  const srcSet = cfg.widths
    .map((w) => `${buildCloudinaryVariantUrl(prefix, assetPath, w, cfg.quality)} ${w}w`)
    .join(', ');

  return {
    src,
    srcSet,
    sizes: cfg.sizes,
  };
}

function optimizeCloudinaryDeliveryUrl(secureUrl: string): string {
  const trimmed = String(secureUrl || '').trim();
  if (!trimmed.includes('/image/upload/')) return trimmed;
  if (trimmed.includes('/image/upload/f_auto')) return trimmed;
  return trimmed.replace('/image/upload/', '/image/upload/f_auto,q_auto/');
}

/**
 * Uploads a File or Base64 data URL directly to Cloudinary using an unsigned upload preset.
 * Returns a fast CDN URL (`https://res.cloudinary.com/.../f_auto,q_auto/...`).
 */
export async function uploadToCloudinary(
  fileOrDataUrl: File | string,
  folder = 'dulzara/products'
): Promise<string> {
  if (!isCloudinaryConfigured()) {
    throw new Error(
      'Cloudinary aún no está configurado. Define VITE_CLOUDINARY_CLOUD_NAME y VITE_CLOUDINARY_UPLOAD_PRESET en Vercel.'
    );
  }

  const formData = new FormData();
  formData.append('file', fileOrDataUrl);
  formData.append('upload_preset', CLOUDINARY_UPLOAD_PRESET);
  formData.append('folder', folder);

  const endpoint = `https://api.cloudinary.com/v1_1/${encodeURIComponent(
    CLOUDINARY_CLOUD_NAME
  )}/image/upload`;

  const res = await fetch(endpoint, {
    method: 'POST',
    body: formData,
  });

  if (!res.ok) {
    let detail = '';
    try {
      const errJson = (await res.json()) as { error?: { message?: string } };
      detail = errJson?.error?.message || '';
    } catch {
      // Ignored
    }
    throw new Error(
      detail
        ? `Cloudinary rechazó la subida: ${detail}`
        : `Error al subir imagen a Cloudinary (HTTP ${res.status}).`
    );
  }

  const data = (await res.json()) as { secure_url?: string; url?: string };
  const rawUrl = data.secure_url || data.url || '';
  if (!rawUrl) {
    throw new Error('Cloudinary no devolvió una URL válida para la imagen.');
  }
  return optimizeCloudinaryDeliveryUrl(rawUrl);
}

/**
 * Smart upload helper for Admin forms:
 * - If Cloudinary is configured, uploads the pre-compressed image to Cloudinary and returns its CDN URL.
 * - Otherwise returns the compressed Base64 data URL seamlessly so nothing breaks before setup.
 */
export async function finalizeAdminImage(
  compressedDataUrl: string,
  folder = 'dulzara/products'
): Promise<{ url: string; hostedInCloud: boolean }> {
  if (!isCloudinaryConfigured()) {
    return { url: compressedDataUrl, hostedInCloud: false };
  }
  const cloudUrl = await uploadToCloudinary(compressedDataUrl, folder);
  return { url: cloudUrl, hostedInCloud: true };
}
