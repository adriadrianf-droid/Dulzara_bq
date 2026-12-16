import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  PRIVATE_PRODUCT_FIELDS,
  type CatalogBackupEnvelope,
  sanitizePublicRecord,
  canonicalJsonStringify,
  normalizeCatalogBackupCore,
  computeCatalogChecksum,
  evaluateCatalogBackupCandidate,
} from './backupValidation.js';

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT_FROM_MODULE = path.resolve(MODULE_DIR, '..', '..');

export {
  PRIVATE_PRODUCT_FIELDS,
  sanitizePublicRecord,
  canonicalJsonStringify,
  normalizeCatalogBackupCore,
  computeCatalogChecksum,
  evaluateCatalogBackupCandidate,
};
export type { CatalogBackupEnvelope };

export const CANONICAL_ORIGIN = 'https://dulzara.vercel.app';
export const FIRESTORE_PROJECT_ID = 'turing-valor-007pf';
export const FIRESTORE_DATABASE_ID =
  'ai-studio-dulzaratiendadem-a5afeb1e-af60-4534-9811-a82e4d0c9908';
export const FIRESTORE_BASE = `https://firestore.googleapis.com/v1/projects/${FIRESTORE_PROJECT_ID}/databases/${FIRESTORE_DATABASE_ID}/documents`;

export const AUTHORIZED_ADMIN_EMAILS = new Set([
  'rosalessanjuancristian@gmail.com',
  'dulzara.bq@gmail.com',
]);

const SENTINEL_CHECK_INTERVAL_MS = 5 * 60 * 1000; // Check settings sentinel at most every 5 min
const FULL_REFRESH_CEILING_MS = 4 * 60 * 60 * 1000; // Full safety ceiling every 4 hours
const PAGE_SIZE = 500;
const DEFAULT_MAX_PAGES = 500; // Loop-safety ceiling (250,000 docs); never silently claims partial data is complete
const BACKUP_PUBLISH_COOLDOWN_MS = 30 * 1000;

export interface FirestoreValue {
  stringValue?: string;
  integerValue?: string;
  doubleValue?: number;
  booleanValue?: boolean;
  nullValue?: null;
  timestampValue?: string;
  referenceValue?: string;
  arrayValue?: { values?: FirestoreValue[] };
  mapValue?: { fields?: Record<string, FirestoreValue> };
}

export interface FirestoreDocument {
  name?: string;
  fields?: Record<string, FirestoreValue>;
  updateTime?: string;
  createTime?: string;
}

interface FirestoreRunQueryRow {
  document?: FirestoreDocument;
}

export interface CatalogSnapshotPayload {
  schemaVersion: number;
  version: number;
  generatedAt: string;
  fetchedAt: number;
  checkedAt: number;
  settingsVersion: string;
  checksum: string;
  source: 'firestore' | 'memory-cache' | 'external-backup' | 'static-backup';
  stale: boolean;
  products: Record<string, unknown>[];
  brands: Record<string, unknown>[];
  categories: Record<string, unknown>[];
  settings: Record<string, unknown> | null;
}

const FIRESTORE_QUOTA_BACKOFF_SCHEDULE_MS = [
  60 * 1000, // 1 min
  3 * 60 * 1000, // 3 min
  10 * 60 * 1000, // 10 min
  15 * 60 * 1000, // 15 min
];
const ADMIN_TOKEN_CACHE_TTL_MS = 60 * 1000;
const ADMIN_TOKEN_CACHE_MAX_ENTRIES = 32;

let cachedCatalog: CatalogSnapshotPayload | null = null;
let inflightLoad: Promise<CatalogSnapshotPayload | null> | null = null;
let lastBackupPublishedAt = 0;
let lastPublishedChecksum = '';
let firestoreQuotaBlockedUntilMs = 0;
let firestoreConsecutiveFailures = 0;
const verifiedAdminTokenCache = new Map<
  string,
  { email: string; uid?: string; expiresAt: number }
>();

function recordFirestoreFailure(status?: number): void {
  firestoreConsecutiveFailures += 1;
  const idx =
    status === 429
      ? Math.min(firestoreConsecutiveFailures, FIRESTORE_QUOTA_BACKOFF_SCHEDULE_MS.length - 1)
      : Math.min(
          firestoreConsecutiveFailures - 1,
          FIRESTORE_QUOTA_BACKOFF_SCHEDULE_MS.length - 1
        );
  const delayMs = FIRESTORE_QUOTA_BACKOFF_SCHEDULE_MS[Math.max(0, idx)];
  firestoreQuotaBlockedUntilMs = Date.now() + delayMs;
}

function clearFirestoreFailureState(): void {
  firestoreConsecutiveFailures = 0;
  firestoreQuotaBlockedUntilMs = 0;
}

export function getWarmCatalogSnapshot(): CatalogSnapshotPayload | null {
  if (!cachedCatalog || cachedCatalog.products.length === 0) return null;
  if (Date.now() - cachedCatalog.checkedAt >= FULL_REFRESH_CEILING_MS) return null;
  return cachedCatalog;
}

export function getFirestoreBackoffStateForTesting(): {
  blockedUntilMs: number;
  consecutiveFailures: number;
} {
  return {
    blockedUntilMs: firestoreQuotaBlockedUntilMs,
    consecutiveFailures: firestoreConsecutiveFailures,
  };
}

export function decodeFirestoreValue(val: FirestoreValue | undefined): unknown {
  if (!val) return undefined;
  if ('stringValue' in val && val.stringValue !== undefined) return val.stringValue;
  if ('booleanValue' in val && val.booleanValue !== undefined) return val.booleanValue;
  if ('integerValue' in val && val.integerValue !== undefined) {
    const num = Number(val.integerValue);
    return Number.isFinite(num) ? num : 0;
  }
  if ('doubleValue' in val && val.doubleValue !== undefined) return val.doubleValue;
  if ('timestampValue' in val && val.timestampValue !== undefined) return val.timestampValue;
  if ('nullValue' in val) return null;
  if (val.arrayValue) {
    const items = val.arrayValue.values || [];
    return items.map((entry) => decodeFirestoreValue(entry));
  }
  if (val.mapValue) {
    const fields = val.mapValue.fields || {};
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(fields)) {
      const decoded = decodeFirestoreValue(v);
      if (decoded !== undefined) {
        out[k] = decoded;
      }
    }
    return out;
  }
  return undefined;
}

export function decodeDocument(
  doc: FirestoreDocument,
  stripPrivateFields = false
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const docId = doc.name ? doc.name.split('/').pop() || '' : '';
  const fields = doc.fields || {};
  for (const [key, val] of Object.entries(fields)) {
    if (stripPrivateFields && PRIVATE_PRODUCT_FIELDS.has(key)) continue;
    const decoded = decodeFirestoreValue(val);
    if (decoded !== undefined) {
      out[key] = decoded;
    }
  }
  if (!out.id && docId) {
    out.id = docId;
  }
  return out;
}

export function validateCatalogBackup(
  candidate: unknown,
  previous?: CatalogSnapshotPayload | null,
  options?: { allowShrink?: boolean; requireFreshPrimary?: boolean }
): CatalogBackupEnvelope | null {
  const evaluation = evaluateCatalogBackupCandidate(candidate, previous, options);
  return evaluation.accepted && evaluation.envelope ? evaluation.envelope : null;
}

/**
 * Paginated Firestore REST :runQuery reader using __name__ cursor pagination.
 * Paginates until exhaustion with loop/cursor protection and explicit `complete` / `truncated`
 * flags so partial downloads are NEVER silently presented as complete.
 */
export async function fetchAllCollectionDocs(
  collectionName: string,
  options?: { pageSize?: number; maxPages?: number; fieldPaths?: string[]; timeoutMs?: number }
): Promise<{
  docs: FirestoreDocument[];
  ok: boolean;
  complete: boolean;
  truncated: boolean;
  status?: number;
}> {
  const pageSize = Math.min(Math.max(1, options?.pageSize ?? PAGE_SIZE), 500);
  const maxPages = Math.max(1, options?.maxPages ?? DEFAULT_MAX_PAGES);
  const timeoutMs = options?.timeoutMs ?? 8000;

  const allDocs: FirestoreDocument[] = [];
  const seenNames = new Set<string>();
  let lastDocName: string | null = null;
  let reachedEnd = false;
  let cursorStalled = false;

  for (let page = 0; page < maxPages; page++) {
    let pageDocs: FirestoreDocument[] | null = null;
    let lastStatus = 0;

    for (let attempt = 0; attempt < 2; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const structuredQuery: Record<string, unknown> = {
          from: [{ collectionId: collectionName }],
          orderBy: [{ field: { fieldPath: '__name__' }, direction: 'ASCENDING' }],
          limit: pageSize,
        };
        if (options?.fieldPaths && options.fieldPaths.length > 0) {
          structuredQuery.select = {
            fields: options.fieldPaths.map((fieldPath) => ({ fieldPath })),
          };
        }
        if (lastDocName) {
          structuredQuery.startAt = {
            values: [{ referenceValue: lastDocName }],
            before: false,
          };
        }

        const res = await fetch(`${FIRESTORE_BASE}:runQuery`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ structuredQuery }),
          signal: controller.signal,
        });
        clearTimeout(timer);
        lastStatus = res.status;

        if (!res.ok) {
          // Never retry 429 quota or 403 permission errors
          if (attempt === 0 && res.status >= 500) {
            await new Promise((r) => setTimeout(r, 250));
            continue;
          }
          return { docs: [], ok: false, complete: false, truncated: false, status: res.status };
        }

        const rows = (await res.json()) as FirestoreRunQueryRow[];
        const batch: FirestoreDocument[] = [];
        if (Array.isArray(rows)) {
          for (const row of rows) {
            if (row && row.document) {
              batch.push(row.document);
            }
          }
        }
        pageDocs = batch;
        break;
      } catch {
        clearTimeout(timer);
        if (attempt === 0) {
          await new Promise((r) => setTimeout(r, 250));
          continue;
        }
        return { docs: [], ok: false, complete: false, truncated: false, status: lastStatus || 0 };
      }
    }

    if (!pageDocs) {
      return { docs: [], ok: false, complete: false, truncated: false, status: lastStatus };
    }

    for (const d of pageDocs) {
      if (d.name) {
        if (seenNames.has(d.name)) continue;
        seenNames.add(d.name);
      }
      allDocs.push(d);
    }

    if (pageDocs.length < pageSize) {
      reachedEnd = true;
      break;
    }

    const tail = pageDocs[pageDocs.length - 1];
    if (!tail?.name || tail.name === lastDocName) {
      cursorStalled = true;
      break;
    }
    lastDocName = tail.name;
  }

  const complete = reachedEnd && !cursorStalled;
  const truncated = !complete;
  return { docs: allDocs, ok: true, complete, truncated, status: 200 };
}

export async function fetchStoreSettingsWithMeta(): Promise<{
  doc: Record<string, unknown> | null;
  versionStamp: string;
  catalogVersionMs: number;
  ok: boolean;
  status?: number;
}> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4500);
  try {
    const res = await fetch(`${FIRESTORE_BASE}/settings/store`, {
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (res.status === 404) {
      return { doc: null, versionStamp: 'empty', catalogVersionMs: 0, ok: true, status: 404 };
    }
    if (!res.ok) {
      return { doc: null, versionStamp: '', catalogVersionMs: 0, ok: false, status: res.status };
    }
    const raw = (await res.json()) as FirestoreDocument;
    const decoded = decodeDocument(raw, false);
    const catalogUpdatedAt =
      typeof decoded.catalogUpdatedAt === 'string' ? decoded.catalogUpdatedAt : '';
    const catalogVersionNum =
      typeof decoded.catalogVersion === 'number' && Number.isFinite(decoded.catalogVersion)
        ? decoded.catalogVersion
        : typeof decoded.catalogVersion === 'string' && Number.isFinite(Number(decoded.catalogVersion))
        ? Number(decoded.catalogVersion)
        : 0;
    const catalogUpdatedMs = catalogUpdatedAt ? Date.parse(catalogUpdatedAt) : NaN;
    const updateTimeMs = raw.updateTime ? Date.parse(raw.updateTime) : NaN;
    const catalogVersionMs = Math.max(
      Number.isFinite(catalogVersionNum) ? catalogVersionNum : 0,
      Number.isFinite(catalogUpdatedMs) ? catalogUpdatedMs : 0,
      Number.isFinite(updateTimeMs) ? updateTimeMs : 0
    );
    const versionStamp = `${raw.updateTime || ''}|${catalogUpdatedAt}|${catalogVersionNum || ''}`;
    return { doc: decoded, versionStamp, catalogVersionMs, ok: true, status: 200 };
  } catch {
    clearTimeout(timer);
    return { doc: null, versionStamp: '', catalogVersionMs: 0, ok: false, status: 0 };
  }
}

function isAllowedBackupUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    // Block loopback / private RFC1918 / link-local metadata addresses
    if (
      host === 'localhost' ||
      host.startsWith('127.') ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
      host === '::1'
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export async function loadStaticOrExternalBackup(
  previous?: CatalogSnapshotPayload | null
): Promise<CatalogSnapshotPayload | null> {
  // 1. Optional external persistent backup URL (e.g., Vercel Blob or GitHub Raw) configured server-side
  const externalReadUrl = String(process.env.CATALOG_BACKUP_READ_URL || '').trim();
  if (externalReadUrl && isAllowedBackupUrl(externalReadUrl)) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    try {
      const res = await fetch(externalReadUrl, {
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (res.ok) {
        const parsed = await res.json();
        const validated = validateCatalogBackup(parsed, previous);
        if (validated) {
          const now = Date.now();
          return {
            schemaVersion: validated.schemaVersion,
            version: validated.version,
            generatedAt: validated.generatedAt,
            fetchedAt: now,
            checkedAt: now,
            settingsVersion: '',
            checksum: validated.checksum,
            source: 'external-backup',
            stale: true,
            products: validated.products,
            brands: validated.brands,
            categories: validated.categories,
            settings: validated.settings,
          };
        }
      }
    } catch {
      clearTimeout(timer);
    }
  }

  // 2. Local bundled static backup file (public/catalog-backup.json) if present in runtime filesystem
  const candidatePaths = Array.from(
    new Set([
      path.resolve(process.cwd(), 'public', 'catalog-backup.json'),
      path.resolve(PROJECT_ROOT_FROM_MODULE, 'public', 'catalog-backup.json'),
      path.resolve(process.cwd(), 'dist', 'catalog-backup.json'),
      path.resolve(PROJECT_ROOT_FROM_MODULE, 'dist', 'catalog-backup.json'),
    ])
  );
  for (const filePath of candidatePaths) {
    try {
      if (fs.existsSync(filePath)) {
        const text = fs.readFileSync(filePath, 'utf8');
        const parsed = JSON.parse(text);
        const validated = validateCatalogBackup(parsed, previous);
        if (validated) {
          const now = Date.now();
          return {
            schemaVersion: validated.schemaVersion,
            version: validated.version,
            generatedAt: validated.generatedAt,
            fetchedAt: now,
            checkedAt: now,
            settingsVersion: '',
            checksum: validated.checksum,
            source: 'static-backup',
            stale: true,
            products: validated.products,
            brands: validated.brands,
            categories: validated.categories,
            settings: validated.settings,
          };
        }
      }
    } catch {
      // Try next fallback
    }
  }

  // 3. Static CDN file on Vercel (/catalog-backup.json)
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4500);
  try {
    const res = await fetch(`${CANONICAL_ORIGIN}/catalog-backup.json`, {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (res.ok) {
      const parsed = await res.json();
      const validated = validateCatalogBackup(parsed, previous);
      if (validated) {
        const now = Date.now();
        return {
          schemaVersion: validated.schemaVersion,
          version: validated.version,
          generatedAt: validated.generatedAt,
          fetchedAt: now,
          checkedAt: now,
          settingsVersion: '',
          checksum: validated.checksum,
          source: 'static-backup',
          stale: true,
          products: validated.products,
          brands: validated.brands,
          categories: validated.categories,
          settings: validated.settings,
        };
      }
    }
  } catch {
    clearTimeout(timer);
  }

  return null;
}

export function buildBackupEnvelope(payload: CatalogSnapshotPayload): CatalogBackupEnvelope {
  const cleanProducts = payload.products.map((p) =>
    sanitizePublicRecord(p, { stripPrivate: true, stripBase64: true })
  );
  const cleanBrands = payload.brands.map((b) =>
    sanitizePublicRecord(b, { stripPrivate: true, stripBase64: true })
  );
  const cleanCategories = payload.categories.map((c) =>
    sanitizePublicRecord(c, { stripPrivate: true, stripBase64: true })
  );
  const cleanSettings = payload.settings
    ? sanitizePublicRecord(payload.settings, { stripPrivate: true, stripBase64: true })
    : null;
  const core = {
    products: cleanProducts,
    brands: cleanBrands,
    categories: cleanCategories,
    settings: cleanSettings,
  };
  return {
    schemaVersion: 2,
    version: payload.version,
    generatedAt: payload.generatedAt,
    source: payload.source,
    checksum: computeCatalogChecksum(core),
    counts: {
      products: cleanProducts.length,
      brands: cleanBrands.length,
      categories: cleanCategories.length,
    },
    ...core,
  };
}

/**
 * Publishes an updated, validated catalog backup to configured persistent storage
 * (GitHub Contents API for public/catalog-backup.json and/or authenticated HTTPS webhook).
 * Never sends private inventory/supplier fields or PII. Skips cleanly if unconfigured.
 */
export async function publishPersistentCatalogBackup(
  payload: CatalogSnapshotPayload,
  options?: { force?: boolean }
): Promise<{ published: boolean; targets: string[]; skippedReason?: string }> {
  // Never publish stale or emergency-backup snapshots over the persistent backup
  const evalResult = evaluateCatalogBackupCandidate(payload, null, {
    requireFreshPrimary: true,
  });
  if (!evalResult.accepted || !evalResult.envelope) {
    return {
      published: false,
      targets: [],
      skippedReason: evalResult.reason || 'invalid_payload',
    };
  }
  const validated = evalResult.envelope;

  const now = Date.now();
  if (
    !options?.force &&
    lastPublishedChecksum === validated.checksum &&
    now - lastBackupPublishedAt < BACKUP_PUBLISH_COOLDOWN_MS
  ) {
    return { published: false, targets: [], skippedReason: 'unchanged_coalesced' };
  }

  const targets: string[] = [];

  // Target 1: GitHub Contents API (free persistent static backup -> auto-served via Vercel CDN)
  const ghToken = String(process.env.CATALOG_BACKUP_GITHUB_TOKEN || '').trim();
  const ghRepo = String(process.env.CATALOG_BACKUP_GITHUB_REPO || '').trim(); // owner/repo
  const ghBranch = String(process.env.CATALOG_BACKUP_GITHUB_BRANCH || 'main').trim();
  const ghPath = 'public/catalog-backup.json';

  if (ghToken && /^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(ghRepo)) {
    try {
      const apiBase = `https://api.github.com/repos/${ghRepo}/contents/${ghPath}`;
      let existingSha: string | undefined;
      const getRes = await fetch(`${apiBase}?ref=${encodeURIComponent(ghBranch)}`, {
        headers: {
          Authorization: `Bearer ${ghToken}`,
          Accept: 'application/vnd.github+json',
          'User-Agent': 'Dulzara-Catalog-Backup',
        },
      });
      if (getRes.ok) {
        const meta = (await getRes.json()) as { sha?: string };
        existingSha = meta.sha;
      }

      const contentBase64 = Buffer.from(JSON.stringify(validated), 'utf8').toString('base64');
      const putRes = await fetch(apiBase, {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${ghToken}`,
          Accept: 'application/vnd.github+json',
          'Content-Type': 'application/json',
          'User-Agent': 'Dulzara-Catalog-Backup',
        },
        body: JSON.stringify({
          message: `chore(catalog): sync catalog backup (${validated.counts.products} products)`,
          content: contentBase64,
          branch: ghBranch,
          ...(existingSha ? { sha: existingSha } : {}),
        }),
      });
      if (putRes.ok) {
        targets.push('github-static-backup');
      }
    } catch {
      // Non-fatal
    }
  }

  // Target 2: Optional custom authenticated backup webhook (e.g. Cloudflare R2 Worker / S3 / Vercel Blob bridge)
  const webhookUrl = String(process.env.CATALOG_BACKUP_WEBHOOK_URL || '').trim();
  const webhookSecret = String(process.env.CATALOG_BACKUP_WEBHOOK_SECRET || '').trim();
  if (webhookUrl && isAllowedBackupUrl(webhookUrl)) {
    try {
      const bodyStr = JSON.stringify(validated);
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (webhookSecret) {
        const sig = crypto
          .createHmac('sha256', webhookSecret)
          .update(bodyStr)
          .digest('hex');
        headers['X-Dulzara-Signature'] = `sha256=${sig}`;
      }
      const res = await fetch(webhookUrl, {
        method: 'POST',
        headers,
        body: bodyStr,
      });
      if (res.ok) {
        targets.push('custom-backup-webhook');
      }
    } catch {
      // Non-fatal
    }
  }

  if (targets.length > 0) {
    lastBackupPublishedAt = now;
    lastPublishedChecksum = validated.checksum;
    return { published: true, targets };
  }

  return {
    published: false,
    targets: [],
    skippedReason: 'no_external_backup_configured',
  };
}

/**
 * Loads the authoritative public catalog with:
 * 1. In-memory warm cache reuse (<5 min = 0 Firestore reads).
 * 2. Settings sentinel check between 5 min and 4 hours (if unchanged = 0 product reads!).
 * 3. Optional `preferSharedBackupOnColdStart` (used by /api/orders): on a cold container, checks
 *    the validated persistent backup + 1 lightweight `settings/store` read; if the backup is
 *    already up to date, reuses it with 0 product/brand/category collection scans!
 * 4. Full paginated Firestore refresh when admin edits changed the sentinel or >4h elapsed.
 * 5. Automatic fallback to last valid RAM cache -> external/static backup if Firestore fails or hits quota.
 */
export async function loadServerCatalog(options?: {
  forceRefresh?: boolean;
  allowShrink?: boolean;
  preferSharedBackupOnColdStart?: boolean;
}): Promise<CatalogSnapshotPayload | null> {
  const now = Date.now();
  const forceRefresh = Boolean(options?.forceRefresh);
  const preferSharedBackupOnColdStart = Boolean(options?.preferSharedBackupOnColdStart);

  if (
    !forceRefresh &&
    cachedCatalog &&
    !cachedCatalog.stale &&
    now - cachedCatalog.checkedAt < SENTINEL_CHECK_INTERVAL_MS
  ) {
    // Preserve emergency backup source label so downstream sync jobs never mistake it for live Firestore
    const effectiveSource =
      cachedCatalog.source === 'firestore' || cachedCatalog.source === 'memory-cache'
        ? 'memory-cache'
        : cachedCatalog.source;
    return { ...cachedCatalog, source: effectiveSource };
  }

  // Progressive quota/outage circuit breaker: while Firestore is in backoff after HTTP 429 or
  // repeated failures, serve cached or persistent backup immediately with 0 Firestore HTTP calls.
  if (!forceRefresh && now < firestoreQuotaBlockedUntilMs) {
    if (cachedCatalog && cachedCatalog.products.length > 0) {
      return {
        ...cachedCatalog,
        stale: true,
        source:
          cachedCatalog.source === 'static-backup' || cachedCatalog.source === 'external-backup'
            ? cachedCatalog.source
            : 'memory-cache',
      };
    }
    const backup = await loadStaticOrExternalBackup(null);
    if (backup) {
      cachedCatalog = backup;
      return backup;
    }
    return null;
  }

  if (inflightLoad && !forceRefresh) {
    return inflightLoad;
  }

  let currentRun: Promise<CatalogSnapshotPayload | null> | null = null;
  currentRun = (async (): Promise<CatalogSnapshotPayload | null> => {
    try {
      // Lightweight settings sentinel check (1 single document read)
      const settingsCheck = await fetchStoreSettingsWithMeta();
      if (!settingsCheck.ok) {
        recordFirestoreFailure(settingsCheck.status);
      }

      if (
        !forceRefresh &&
        cachedCatalog &&
        !cachedCatalog.stale &&
        settingsCheck.ok &&
        settingsCheck.versionStamp &&
        settingsCheck.versionStamp === cachedCatalog.settingsVersion &&
        now - cachedCatalog.fetchedAt < FULL_REFRESH_CEILING_MS
      ) {
        clearFirestoreFailureState();
        const effectiveSource =
          cachedCatalog.source === 'firestore' || cachedCatalog.source === 'memory-cache'
            ? 'memory-cache'
            : cachedCatalog.source;
        const nextSettings = settingsCheck.doc
          ? sanitizePublicRecord(settingsCheck.doc, { stripPrivate: true, stripBase64: true })
          : cachedCatalog.settings;
        const refreshedChecksum = computeCatalogChecksum(
          normalizeCatalogBackupCore({
            products: cachedCatalog.products,
            brands: cachedCatalog.brands,
            categories: cachedCatalog.categories,
            settings: nextSettings,
          })
        );
        cachedCatalog = {
          ...cachedCatalog,
          checkedAt: Date.now(),
          settings: nextSettings,
          checksum: refreshedChecksum,
        };
        return { ...cachedCatalog, source: effectiveSource };
      }

      // Cold-start optimization (used by /api/orders so cold containers don't scan the full
      // products/brands/categories collections when the validated static/external backup is current).
      if (preferSharedBackupOnColdStart && !forceRefresh && !cachedCatalog) {
        const backup = await loadStaticOrExternalBackup(null);
        if (backup) {
          const backupSettingsVersion =
            backup.settings && typeof backup.settings.catalogVersion === 'number'
              ? backup.settings.catalogVersion
              : 0;
          const backupGeneratedMs = Date.parse(backup.generatedAt) || 0;
          const backupVersionMs = Math.max(
            backup.version || 0,
            backupGeneratedMs,
            backupSettingsVersion
          );

          if (!settingsCheck.ok) {
            // Firestore unavailable/quota exhausted: serve validated backup immediately (0 scans)
            cachedCatalog = backup;
            return backup;
          }

          if (settingsCheck.catalogVersionMs <= backupVersionMs) {
            clearFirestoreFailureState();
            const mergedSettings = settingsCheck.doc
              ? sanitizePublicRecord(settingsCheck.doc, { stripPrivate: true, stripBase64: true })
              : backup.settings;
            const hydratedChecksum = computeCatalogChecksum(
              normalizeCatalogBackupCore({
                products: backup.products,
                brands: backup.brands,
                categories: backup.categories,
                settings: mergedSettings,
              })
            );
            const hydrated: CatalogSnapshotPayload = {
              ...backup,
              checkedAt: Date.now(),
              settingsVersion: settingsCheck.versionStamp,
              settings: mergedSettings,
              checksum: hydratedChecksum,
              // Not stale because settings/store confirmed no newer catalog version exists,
              // yet keep source = 'static-backup'/'external-backup' for full transparency!
              stale: false,
            };
            cachedCatalog = hydrated;
            return hydrated;
          }
        }
      }

      // If settings check succeeded (or we need full refresh), fetch all collections paginated
      if (settingsCheck.ok || forceRefresh) {
        const [productsRes, brandsRes, categoriesRes] = await Promise.all([
          fetchAllCollectionDocs('products'),
          fetchAllCollectionDocs('brands'),
          fetchAllCollectionDocs('categories'),
        ]);

        if (
          productsRes.ok &&
          productsRes.complete &&
          brandsRes.ok &&
          brandsRes.complete &&
          categoriesRes.ok &&
          categoriesRes.complete
        ) {
          const decodedProducts = productsRes.docs.map((d) =>
            sanitizePublicRecord(decodeDocument(d, true), {
              stripPrivate: true,
              stripBase64: true,
            })
          );
          const decodedBrands = brandsRes.docs.map((d) =>
            sanitizePublicRecord(decodeDocument(d, false), {
              stripPrivate: true,
              stripBase64: true,
            })
          );
          const decodedCategories = categoriesRes.docs.map((d) =>
            sanitizePublicRecord(decodeDocument(d, false), {
              stripPrivate: true,
              stripBase64: true,
            })
          );
          const decodedSettings = settingsCheck.ok
            ? settingsCheck.doc
              ? sanitizePublicRecord(settingsCheck.doc, { stripPrivate: true, stripBase64: true })
              : null
            : cachedCatalog?.settings ?? null;

          const refreshedNow = Date.now();
          const candidateEnvelope = validateCatalogBackup(
            {
              schemaVersion: 2,
              version: Math.max(refreshedNow, settingsCheck.catalogVersionMs || 0),
              generatedAt: new Date(refreshedNow).toISOString(),
              source: 'firestore',
              products: decodedProducts,
              brands: decodedBrands,
              categories: decodedCategories,
              settings: decodedSettings,
            },
            cachedCatalog,
            { allowShrink: options?.allowShrink }
          );

          if (candidateEnvelope) {
            clearFirestoreFailureState();
            const nextCatalog: CatalogSnapshotPayload = {
              schemaVersion: 2,
              version: candidateEnvelope.version,
              generatedAt: candidateEnvelope.generatedAt,
              fetchedAt: refreshedNow,
              checkedAt: refreshedNow,
              settingsVersion: settingsCheck.versionStamp,
              checksum: candidateEnvelope.checksum,
              source: 'firestore',
              stale: false,
              products: decodedProducts,
              brands: decodedBrands,
              categories: decodedCategories,
              settings: decodedSettings,
            };
            cachedCatalog = nextCatalog;
            return nextCatalog;
          }
        } else {
          const failedStatus =
            !productsRes.ok
              ? productsRes.status
              : !brandsRes.ok
              ? brandsRes.status
              : !categoriesRes.ok
              ? categoriesRes.status
              : 0;
          recordFirestoreFailure(failedStatus);
        }
      }

      // Fallback 1: Preserve last known valid in-memory snapshot (explicitly marked stale)
      if (cachedCatalog && cachedCatalog.products.length > 0) {
        return {
          ...cachedCatalog,
          stale: true,
          source:
            cachedCatalog.source === 'static-backup' || cachedCatalog.source === 'external-backup'
              ? cachedCatalog.source
              : 'memory-cache',
        };
      }

      // Fallback 2: External or static persistent backup (works even when Firestore AND Vercel RAM are cold/down)
      const backup = await loadStaticOrExternalBackup(cachedCatalog);
      if (backup) {
        cachedCatalog = backup;
        return backup;
      }

      return null;
    } finally {
      if (inflightLoad === currentRun) {
        inflightLoad = null;
      }
    }
  })();

  if (!forceRefresh) {
    inflightLoad = currentRun;
  }
  return currentRun;
}

export function getCachedCatalogForTesting(): CatalogSnapshotPayload | null {
  return cachedCatalog;
}

export function resetServerCatalogCacheForTesting(): void {
  cachedCatalog = null;
  inflightLoad = null;
  clearFirestoreFailureState();
  verifiedAdminTokenCache.clear();
}

/**
 * Verifies a Firebase Auth ID token server-side via Identity Toolkit REST API
 * and ensures the user is an authorized verified Dulzara administrator.
 */
export async function verifyAdminFirebaseToken(
  authHeader: string | undefined
): Promise<{ ok: boolean; email?: string; uid?: string; reason?: string }> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return { ok: false, reason: 'missing_bearer_token' };
  }
  const idToken = authHeader.slice(7).trim();
  if (!idToken || idToken.length > 8192) {
    return { ok: false, reason: 'invalid_token_format' };
  }

  const tokenHash = crypto.createHash('sha256').update(idToken).digest('hex');
  const now = Date.now();
  const cachedAuth = verifiedAdminTokenCache.get(tokenHash);
  if (cachedAuth && now < cachedAuth.expiresAt) {
    return { ok: true, email: cachedAuth.email, uid: cachedAuth.uid };
  }
  if (cachedAuth) {
    verifiedAdminTokenCache.delete(tokenHash);
  }

  let webApiKey = String(process.env.FIREBASE_WEB_API_KEY || '').trim();
  if (!webApiKey) {
    const cfgCandidates = Array.from(
      new Set([
        path.resolve(process.cwd(), 'firebase-applet-config.json'),
        path.resolve(PROJECT_ROOT_FROM_MODULE, 'firebase-applet-config.json'),
      ])
    );
    for (const cfgPath of cfgCandidates) {
      try {
        if (fs.existsSync(cfgPath)) {
          const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as { apiKey?: string };
          const found = String(cfg.apiKey || '').trim();
          if (found) {
            webApiKey = found;
            break;
          }
        }
      } catch {
        // Try next candidate
      }
    }
  }
  if (!webApiKey) {
    return { ok: false, reason: 'missing_firebase_web_api_key' };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(webApiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
        signal: controller.signal,
      }
    );
    clearTimeout(timer);
    if (!res.ok) {
      return { ok: false, reason: 'invalid_or_expired_token' };
    }
    const data = (await res.json()) as {
      users?: Array<{ localId?: string; email?: string; emailVerified?: boolean }>;
    };
    const user = data.users?.[0];
    if (!user?.email || !user.emailVerified) {
      return { ok: false, reason: 'email_not_verified' };
    }
    const lowerEmail = user.email.toLowerCase();
    if (!AUTHORIZED_ADMIN_EMAILS.has(lowerEmail)) {
      return { ok: false, reason: 'not_authorized_admin' };
    }
    if (verifiedAdminTokenCache.size >= ADMIN_TOKEN_CACHE_MAX_ENTRIES) {
      const oldestKey = verifiedAdminTokenCache.keys().next().value;
      if (oldestKey) verifiedAdminTokenCache.delete(oldestKey);
    }
    verifiedAdminTokenCache.set(tokenHash, {
      email: lowerEmail,
      uid: user.localId,
      expiresAt: Date.now() + ADMIN_TOKEN_CACHE_TTL_MS,
    });
    return { ok: true, email: lowerEmail, uid: user.localId };
  } catch {
    clearTimeout(timer);
    return { ok: false, reason: 'auth_lookup_failed' };
  }
}

export function resolveAllowedCorsOrigin(originHeader: string | undefined): string | null {
  if (!originHeader) return null;
  const trimmed = originHeader.trim();
  if (
    trimmed === CANONICAL_ORIGIN ||
    trimmed === 'http://localhost:3000' ||
    trimmed === 'http://127.0.0.1:3000' ||
    /^https:\/\/[a-z0-9-]+\.vercel\.app$/i.test(trimmed) ||
    /^https:\/\/[a-z0-9-]+\.run\.app$/i.test(trimmed)
  ) {
    return trimmed;
  }
  return null;
}
