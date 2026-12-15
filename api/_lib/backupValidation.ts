import crypto from 'node:crypto';

export const PRIVATE_PRODUCT_FIELDS = new Set([
  'supplierCost',
  'supplierStatus',
  'supplierName',
  'source',
  'physicalStockBackup',
]);

export const EMERGENCY_FALLBACK_SOURCES = new Set([
  'static-backup',
  'external-backup',
  'emergency-backup',
  'local-cache',
]);

export interface CatalogBackupEnvelope {
  schemaVersion: number;
  version: number;
  generatedAt: string;
  source: string;
  checksum: string;
  counts: {
    products: number;
    brands: number;
    categories: number;
  };
  products: Record<string, unknown>[];
  brands: Record<string, unknown>[];
  categories: Record<string, unknown>[];
  settings: Record<string, unknown> | null;
}

export interface BackupCandidateEvaluation {
  accepted: boolean;
  reason?:
    | 'invalid_payload'
    | 'stale_response'
    | 'emergency_source'
    | 'missing_version'
    | 'empty_products'
    | 'version_regression'
    | 'unexpected_shrink'
    | 'checksum_mismatch';
  envelope?: CatalogBackupEnvelope;
}

export function sanitizePublicRecord(
  record: Record<string, unknown>,
  options?: { stripPrivate?: boolean; stripBase64?: boolean }
): Record<string, unknown> {
  const stripPrivate = options?.stripPrivate ?? true;
  const stripBase64 = options?.stripBase64 ?? false;
  const out: Record<string, unknown> = {};

  for (const [key, val] of Object.entries(record)) {
    if (stripPrivate && PRIVATE_PRODUCT_FIELDS.has(key)) continue;
    if (stripBase64 && typeof val === 'string' && val.trim().startsWith('data:image/')) {
      continue;
    }
    if (key === 'galleryImages' && Array.isArray(val)) {
      const cleanGallery = val.filter(
        (img) =>
          typeof img === 'string' &&
          img.trim().length > 0 &&
          (!stripBase64 || !img.trim().startsWith('data:image/'))
      );
      if (cleanGallery.length > 0) out.galleryImages = cleanGallery;
      continue;
    }
    if (key === 'shades' && Array.isArray(val)) {
      out.shades = val.map((entry) => {
        if (!entry || typeof entry !== 'object') return entry;
        const copy = { ...(entry as Record<string, unknown>) };
        if (
          stripBase64 &&
          typeof copy.imageUrl === 'string' &&
          copy.imageUrl.trim().startsWith('data:image/')
        ) {
          delete copy.imageUrl;
        }
        return copy;
      });
      continue;
    }
    if (val !== undefined) {
      out[key] = val;
    }
  }
  return out;
}

export function canonicalizeJsonValue(value: unknown): unknown {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => (item === undefined ? null : canonicalizeJsonValue(item)));
  }
  const obj = value as Record<string, unknown>;
  const sorted: Record<string, unknown> = {};
  for (const key of Object.keys(obj).sort()) {
    const entry = obj[key];
    if (entry !== undefined) {
      sorted[key] = canonicalizeJsonValue(entry);
    }
  }
  return sorted;
}

export function canonicalJsonStringify(value: unknown): string {
  return JSON.stringify(canonicalizeJsonValue(value));
}

export interface NormalizedCatalogCore {
  products: Record<string, unknown>[];
  brands: Record<string, unknown>[];
  categories: Record<string, unknown>[];
  settings: Record<string, unknown> | null;
}

export function normalizeCatalogBackupCore(raw: {
  products?: unknown;
  brands?: unknown;
  categories?: unknown;
  settings?: unknown;
}): NormalizedCatalogCore {
  const cleanProducts = Array.isArray(raw.products)
    ? raw.products
        .filter((p): p is Record<string, unknown> => {
          if (!p || typeof p !== 'object') return false;
          const item = p as Record<string, unknown>;
          return (
            typeof item.id === 'string' &&
            item.id.trim().length > 0 &&
            typeof item.name === 'string' &&
            item.name.trim().length > 0 &&
            typeof item.price === 'number' &&
            Number.isFinite(item.price) &&
            item.price >= 0
          );
        })
        .map((p) => sanitizePublicRecord(p, { stripPrivate: true, stripBase64: true }))
    : [];

  const cleanBrands = Array.isArray(raw.brands)
    ? raw.brands
        .filter((b): b is Record<string, unknown> => Boolean(b && typeof b === 'object'))
        .map((b) => sanitizePublicRecord(b, { stripPrivate: true, stripBase64: true }))
    : [];

  const cleanCategories = Array.isArray(raw.categories)
    ? raw.categories
        .filter((c): c is Record<string, unknown> => Boolean(c && typeof c === 'object'))
        .map((c) => sanitizePublicRecord(c, { stripPrivate: true, stripBase64: true }))
    : [];

  const cleanSettings =
    raw.settings && typeof raw.settings === 'object'
      ? sanitizePublicRecord(raw.settings as Record<string, unknown>, {
          stripPrivate: true,
          stripBase64: true,
        })
      : null;

  return {
    products: cleanProducts,
    brands: cleanBrands,
    categories: cleanCategories,
    settings: cleanSettings,
  };
}

export function computeCatalogChecksum(core: NormalizedCatalogCore): string {
  return crypto.createHash('sha256').update(canonicalJsonStringify(core)).digest('hex');
}

/**
 * Evaluates a catalog payload candidate for persistence as a backup or for hydration.
 *
 * Strict rules when `requireFreshPrimary` is true (used by backup publishers & GitHub sync workflow):
 * - Rejects `stale === true`
 * - Rejects emergency/fallback sources (`static-backup`, `external-backup`, etc.)
 * - Requires an authentic numeric `version` (never fabricates `Date.now()` to disguise old data!)
 * - Rejects version regressions (`candidateVersion < previous.version`)
 * - Rejects drastic unintended truncation (`< 40%` of previous products unless `allowShrink`)
 * - Verifies SHA-256 checksum if provided
 */
export function evaluateCatalogBackupCandidate(
  candidate: unknown,
  previous?: {
    version: number;
    generatedAt?: string;
    products: unknown[];
    checksum?: string;
  } | null,
  options?: {
    allowShrink?: boolean;
    requireFreshPrimary?: boolean;
  }
): BackupCandidateEvaluation {
  if (!candidate || typeof candidate !== 'object') {
    return { accepted: false, reason: 'invalid_payload' };
  }
  const raw = candidate as Record<string, unknown>;
  const requireFreshPrimary = Boolean(options?.requireFreshPrimary);

  if (requireFreshPrimary) {
    if (raw.ok === false) {
      return { accepted: false, reason: 'invalid_payload' };
    }
    if (raw.stale === true) {
      return { accepted: false, reason: 'stale_response' };
    }
    const rawSource = typeof raw.source === 'string' ? raw.source.trim().toLowerCase() : '';
    if (!rawSource || EMERGENCY_FALLBACK_SOURCES.has(rawSource)) {
      return { accepted: false, reason: 'emergency_source' };
    }
    // Only fresh Firestore (or fresh memory-cache that originated from Firestore and has stale === false)
    // is eligible to overwrite the persistent catalog backup.
    if (rawSource !== 'firestore' && rawSource !== 'memory-cache') {
      return { accepted: false, reason: 'emergency_source' };
    }
  }

  if (!Array.isArray(raw.products) || raw.products.length === 0) {
    return { accepted: false, reason: 'empty_products' };
  }

  const core = normalizeCatalogBackupCore(raw);
  const {
    products: cleanProducts,
    brands: cleanBrands,
    categories: cleanCategories,
  } = core;

  if (cleanProducts.length === 0) {
    return { accepted: false, reason: 'empty_products' };
  }

  // NEVER fabricate Date.now() when preserving/validating a backup version!
  const parsedGeneratedAtMs =
    typeof raw.generatedAt === 'string' && raw.generatedAt.trim()
      ? Date.parse(raw.generatedAt)
      : NaN;

  const candidateVersion =
    typeof raw.version === 'number' && Number.isFinite(raw.version) && raw.version > 0
      ? raw.version
      : typeof raw.fetchedAt === 'number' && Number.isFinite(raw.fetchedAt) && raw.fetchedAt > 0
      ? raw.fetchedAt
      : Number.isFinite(parsedGeneratedAtMs) && parsedGeneratedAtMs > 0
      ? parsedGeneratedAtMs
      : 0;

  if (candidateVersion <= 0) {
    return { accepted: false, reason: 'missing_version' };
  }

  if (previous) {
    if (
      typeof previous.version === 'number' &&
      Number.isFinite(previous.version) &&
      candidateVersion < previous.version
    ) {
      return { accepted: false, reason: 'version_regression' };
    }
    const prevGeneratedMs =
      typeof previous.generatedAt === 'string' ? Date.parse(previous.generatedAt) : NaN;
    if (
      Number.isFinite(parsedGeneratedAtMs) &&
      Number.isFinite(prevGeneratedMs) &&
      parsedGeneratedAtMs < prevGeneratedMs
    ) {
      return { accepted: false, reason: 'version_regression' };
    }
    if (
      !options?.allowShrink &&
      Array.isArray(previous.products) &&
      previous.products.length >= 20 &&
      cleanProducts.length < Math.floor(previous.products.length * 0.4)
    ) {
      return { accepted: false, reason: 'unexpected_shrink' };
    }
  }

  const computedChecksum = computeCatalogChecksum(core);

  if (typeof raw.checksum === 'string' && raw.checksum.trim().length > 0) {
    const providedChecksum = raw.checksum.trim().toLowerCase();
    if (!/^[a-f0-9]{64}$/.test(providedChecksum)) {
      return { accepted: false, reason: 'checksum_mismatch' };
    }
    const rawCore: NormalizedCatalogCore = {
      products: raw.products as Record<string, unknown>[],
      brands: Array.isArray(raw.brands) ? (raw.brands as Record<string, unknown>[]) : [],
      categories: Array.isArray(raw.categories)
        ? (raw.categories as Record<string, unknown>[])
        : [],
      settings:
        raw.settings && typeof raw.settings === 'object'
          ? (raw.settings as Record<string, unknown>)
          : null,
    };
    const canonicalRawChecksum = computeCatalogChecksum(rawCore);
    const validHashes = new Set([
      computedChecksum,
      canonicalRawChecksum,
      // Backwards compatibility for pre-existing backup envelopes hashed with exact JSON.stringify
      // prior to canonical key-order unification (still requires an exact 256-bit SHA-256 match).
      crypto.createHash('sha256').update(JSON.stringify(core)).digest('hex'),
      crypto.createHash('sha256').update(JSON.stringify(rawCore)).digest('hex'),
    ]);
    if (!validHashes.has(providedChecksum)) {
      return { accepted: false, reason: 'checksum_mismatch' };
    }
  }

  const preservedGeneratedAt =
    typeof raw.generatedAt === 'string' && raw.generatedAt.trim()
      ? raw.generatedAt.trim()
      : new Date(candidateVersion).toISOString();

  return {
    accepted: true,
    envelope: {
      schemaVersion: 2,
      version: candidateVersion,
      generatedAt: preservedGeneratedAt,
      source: typeof raw.source === 'string' ? raw.source : 'validated-backup',
      checksum: computedChecksum,
      counts: {
        products: cleanProducts.length,
        brands: cleanBrands.length,
        categories: cleanCategories.length,
      },
      ...core,
    },
  };
}
