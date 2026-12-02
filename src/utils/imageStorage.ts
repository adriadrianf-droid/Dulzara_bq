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

const CLOUDINARY_CLOUD_NAME = String(
  import.meta.env.VITE_CLOUDINARY_CLOUD_NAME || 'zthp0ulb'
).trim();
const CLOUDINARY_UPLOAD_PRESET = String(
  import.meta.env.VITE_CLOUDINARY_UPLOAD_PRESET || 'dulzara'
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
