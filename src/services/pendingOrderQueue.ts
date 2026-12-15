import { Order, SelectedShade } from '../types/store';

export interface RawCheckoutItem {
  productId: string;
  quantity: number;
  selectedShade?: SelectedShade;
}

export type OrderSyncErrorKind = 'transient' | 'quota' | 'rate_limited' | 'permanent';

export type PendingOrderStatus = 'pending' | 'quota_paused' | 'permanent_error';

export interface PendingOrderEntry {
  order: Order;
  rawItems: RawCheckoutItem[];
  attempts: number;
  nextRetryAt: number;
  createdAt: number;
  lastAttemptAt?: number;
  lastErrorKind?: OrderSyncErrorKind;
  lastErrorCode?: string;
  lastErrorMessage?: string;
  remoteBackupSent?: boolean;
  status: PendingOrderStatus;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface ServerOrderApiResponseLike {
  ok?: boolean;
  orderId?: string;
  persisted?: boolean;
  deduplicated?: boolean;
  remoteBackupSent?: boolean;
  errorKind?: string;
  firestoreErrorKind?: string;
  errorCode?: string;
  code?: string;
  error?: string;
  retryAfterSec?: number;
  verificationStatus?: string;
  priceMismatch?: boolean;
  clientQuotedTotal?: number;
  serverTotal?: number;
  serverSubtotal?: number;
  order?: Order;
}

export const PENDING_ORDERS_STORAGE_KEY = 'dulzara_pending_orders_v1';
export const WRITE_COOLDOWN_STORAGE_KEY = 'dulzara_firebase_write_cooldown_until';
export const FLUSH_LOCK_STORAGE_KEY = 'dulzara_order_flush_lock_v1';

// 72h PII TTL: customer delivery details never linger indefinitely in local browser storage
export const PENDING_ORDER_TTL_MS = 72 * 60 * 60 * 1000;

// Exponential backoff steps (ms): 5s, 15s, 45s, 2m, 5m, 15m, 30m
const BACKOFF_SCHEDULE_MS = [
  5 * 1000,
  15 * 1000,
  45 * 1000,
  2 * 60 * 1000,
  5 * 60 * 1000,
  15 * 60 * 1000,
  30 * 60 * 1000,
];

const QUOTA_COOLDOWN_BASE_MS = 15 * 60 * 1000; // 15 min
const QUOTA_COOLDOWN_MAX_MS = 30 * 60 * 1000; // 30 min

/**
 * Computes exact UTF-8 byte length (required for browser `fetch(..., { keepalive: true })`
 * whose real limit is 64 KiB in UTF-8 bytes, NOT UTF-16 string `.length`).
 */
export function getUtf8ByteLength(text: string): number {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(text).length;
  }
  // Safe fallback for environments without TextEncoder
  let bytes = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code <= 0x7f) bytes += 1;
    else if (code <= 0x7ff) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff) {
      bytes += 4;
      i += 1;
    } else bytes += 3;
  }
  return bytes;
}

/**
 * Classifies an order submission error into `quota`, `rate_limited`, `permanent`, or `transient`.
 * Explicitly honors structured server fields (`errorKind`, `firestoreErrorKind`, `errorCode`)
 * across ALL HTTP status codes (including HTTP 503 with `errorKind: "quota"` and HTTP 202 with `firestoreErrorKind: "quota"`).
 */
export function classifyOrderError(
  code?: string,
  httpStatus?: number,
  message?: string,
  explicitKind?: string
): OrderSyncErrorKind {
  const normKind = String(explicitKind || '').trim().toLowerCase();
  const normCode = String(code || '').trim().toLowerCase();
  const normMsg = String(message || '').trim().toLowerCase();

  if (normKind === 'quota') return 'quota';
  if (normKind === 'rate_limited' || normCode === 'rate-limited' || normCode === 'rate_limited') {
    return 'rate_limited';
  }
  if (normKind === 'permanent') return 'permanent';

  if (
    normCode === 'resource-exhausted' ||
    normCode === 'resource_exhausted' ||
    normCode === 'quota-exceeded' ||
    normMsg.includes('quota') ||
    normMsg.includes('cuota') ||
    normMsg.includes('resource_exhausted') ||
    normMsg.includes('resource-exhausted')
  ) {
    return 'quota';
  }

  if (httpStatus === 429) {
    // Distinguish Firestore quota vs IP rate limiting when code/message hints at it
    if (normMsg.includes('demasiadas solicitudes') || normMsg.includes('rate')) {
      return 'rate_limited';
    }
    return 'quota';
  }

  if (
    httpStatus === 400 ||
    httpStatus === 403 ||
    httpStatus === 409 ||
    httpStatus === 413 ||
    httpStatus === 422 ||
    normCode === 'permission-denied' ||
    normCode === 'invalid-argument' ||
    normCode === 'failed-precondition' ||
    normCode === 'validation-error' ||
    normCode === 'item-unavailable' ||
    normCode === 'shade-unavailable' ||
    normCode === 'insufficient-stock' ||
    normCode === 'document-too-large' ||
    normMsg.includes('permission') ||
    normMsg.includes('insufficient permissions')
  ) {
    return 'permanent';
  }

  return 'transient';
}

export function classifyServerOrderResponse(
  httpStatus: number,
  payload: ServerOrderApiResponseLike | null | undefined
): {
  kind: OrderSyncErrorKind;
  code: string;
  message: string;
  retryAfterMs?: number;
} {
  const explicitKind = payload?.errorKind || payload?.firestoreErrorKind || '';
  const code = payload?.errorCode || payload?.code || `http-${httpStatus}`;
  const message = payload?.error || `HTTP ${httpStatus}`;
  const kind = classifyOrderError(code, httpStatus, message, explicitKind);
  const retryAfterMs =
    typeof payload?.retryAfterSec === 'number' &&
    Number.isFinite(payload.retryAfterSec) &&
    payload.retryAfterSec > 0
      ? Math.round(payload.retryAfterSec * 1000)
      : undefined;
  return { kind, code, message, retryAfterMs };
}

/**
 * Safe browser storage wrapper that automatically degrades to an in-memory map
 * whenever `localStorage` is disabled, blocked (SecurityError), or full (QuotaExceededError).
 */
export class SafeStorage {
  private memory = new Map<string, string>();
  private backing: StorageLike | null;

  constructor(backing?: StorageLike | null) {
    if (backing !== undefined) {
      this.backing = backing;
    } else if (typeof window !== 'undefined') {
      try {
        this.backing = window.localStorage;
      } catch {
        this.backing = null;
      }
    } else {
      this.backing = null;
    }
  }

  getItem(key: string): string | null {
    if (this.backing) {
      try {
        const val = this.backing.getItem(key);
        if (val !== null) return val;
      } catch {
        // Fall back to in-memory mirror
      }
    }
    return this.memory.has(key) ? this.memory.get(key)! : null;
  }

  setItem(key: string, value: string): boolean {
    this.memory.set(key, value);
    if (this.backing) {
      try {
        this.backing.setItem(key, value);
        return true;
      } catch {
        // Blocked or full storage — in-memory mirror keeps checkout working
        return false;
      }
    }
    return true;
  }

  removeItem(key: string): void {
    this.memory.delete(key);
    if (this.backing) {
      try {
        this.backing.removeItem(key);
      } catch {
        // Ignored
      }
    }
  }
}

function deriveRawItemsFromOrder(order: Order): RawCheckoutItem[] {
  if (!Array.isArray(order?.items)) return [];
  return order.items
    .filter((it) => it && it.productId && Number(it.quantity) >= 1)
    .map((it) => ({
      productId: it.productId,
      quantity: Math.floor(Number(it.quantity)),
      ...(it.selectedShade ? { selectedShade: it.selectedShade } : {}),
    }));
}

function isLegacyOrderObject(candidate: unknown): candidate is Order {
  if (!candidate || typeof candidate !== 'object') return false;
  const obj = candidate as Record<string, unknown>;
  return (
    typeof obj.id === 'string' &&
    Array.isArray(obj.items) &&
    typeof obj.customer === 'object' &&
    !('order' in obj)
  );
}

function isValidPendingEntry(candidate: unknown): candidate is PendingOrderEntry {
  if (!candidate || typeof candidate !== 'object') return false;
  const obj = candidate as Record<string, unknown>;
  const order = obj.order as Order | undefined;
  return Boolean(
    order &&
      typeof order === 'object' &&
      typeof order.id === 'string' &&
      Array.isArray(order.items) &&
      order.items.length > 0
  );
}

function stripEntryImagesForCompaction(entry: PendingOrderEntry): PendingOrderEntry {
  return {
    ...entry,
    order: {
      ...entry.order,
      items: entry.order.items.map((it) => ({ ...it, imageUrl: '' })),
    },
  };
}

export class PendingOrderQueue {
  private storage: SafeStorage;
  private nowFn: () => number;

  constructor(options?: { storage?: StorageLike | null; nowFn?: () => number }) {
    this.storage = new SafeStorage(options?.storage);
    this.nowFn = options?.nowFn || (() => Date.now());
  }

  private now(): number {
    return this.nowFn();
  }

  /**
   * Reads queue entries, auto-migrating legacy raw Order[] entries and purging expired PII (>72h).
   */
  readEntries(): PendingOrderEntry[] {
    const raw = this.storage.getItem(PENDING_ORDERS_STORAGE_KEY);
    if (!raw) return [];

    try {
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];

      const now = this.now();
      const entries: PendingOrderEntry[] = [];
      let needsRewrite = false;

      for (const item of parsed) {
        let entry: PendingOrderEntry | null = null;
        if (isValidPendingEntry(item)) {
          entry = {
            ...item,
            rawItems:
              Array.isArray(item.rawItems) && item.rawItems.length > 0
                ? item.rawItems
                : deriveRawItemsFromOrder(item.order),
            attempts: Number.isFinite(item.attempts) ? Math.max(0, item.attempts) : 0,
            nextRetryAt: Number.isFinite(item.nextRetryAt) ? item.nextRetryAt : 0,
            createdAt: Number.isFinite(item.createdAt) ? item.createdAt : now,
            status:
              item.status === 'quota_paused' || item.status === 'permanent_error'
                ? item.status
                : 'pending',
          };
        } else if (isLegacyOrderObject(item)) {
          const createdTs = item.createdAt ? new Date(item.createdAt).getTime() : now;
          entry = {
            order: item,
            rawItems: deriveRawItemsFromOrder(item),
            attempts: 0,
            nextRetryAt: 0,
            createdAt: Number.isFinite(createdTs) && createdTs > 0 ? createdTs : now,
            status: 'pending',
          };
          needsRewrite = true;
        } else {
          needsRewrite = true;
        }

        if (!entry) continue;

        // Enforce 72h PII expiration TTL
        if (now - entry.createdAt > PENDING_ORDER_TTL_MS) {
          needsRewrite = true;
          continue;
        }

        entries.push(entry);
      }

      if (needsRewrite) {
        this.writeEntries(entries);
      }

      return entries;
    } catch {
      return [];
    }
  }

  readOrders(): Order[] {
    return this.readEntries().map((e) => e.order);
  }

  /**
   * Persists ALL unsynced entries without arbitrary 25-order truncation.
   * Only if browser storage hits QuotaExceededError does it compact item images first
   * and, as a last resort, prune oldest `permanent_error` entries before touching active orders.
   */
  private writeEntries(entries: PendingOrderEntry[]): void {
    if (entries.length === 0) {
      this.storage.removeItem(PENDING_ORDERS_STORAGE_KEY);
      return;
    }

    if (this.storage.setItem(PENDING_ORDERS_STORAGE_KEY, JSON.stringify(entries))) {
      return;
    }

    // Storage full: step 1 — strip bulky imageUrls from queued entries while preserving ALL orders
    const compacted = entries.map(stripEntryImagesForCompaction);
    if (this.storage.setItem(PENDING_ORDERS_STORAGE_KEY, JSON.stringify(compacted))) {
      return;
    }

    // Storage still full: step 2 — prune oldest permanent_error entries first, keeping all active unsynced orders
    const pruned = [...compacted];
    while (pruned.length > 1) {
      const permIdx = pruned.findIndex((e) => e.status === 'permanent_error');
      if (permIdx >= 0) {
        pruned.splice(permIdx, 1);
      } else {
        break;
      }
      if (this.storage.setItem(PENDING_ORDERS_STORAGE_KEY, JSON.stringify(pruned))) {
        return;
      }
    }
    // SafeStorage memory mirror still retains the full compacted list even if localStorage is full
  }

  getWriteCooldownUntil(): number {
    const raw = this.storage.getItem(WRITE_COOLDOWN_STORAGE_KEY);
    if (!raw) return 0;
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  }

  isWriteQuotaCooldownActive(): boolean {
    return this.getWriteCooldownUntil() > this.now();
  }

  setWriteQuotaCooldown(durationMs = QUOTA_COOLDOWN_BASE_MS): number {
    const clamped = Math.max(60_000, Math.min(QUOTA_COOLDOWN_MAX_MS, durationMs));
    const until = this.now() + clamped;
    this.storage.setItem(WRITE_COOLDOWN_STORAGE_KEY, String(until));
    return until;
  }

  clearWriteQuotaCooldown(): void {
    this.storage.removeItem(WRITE_COOLDOWN_STORAGE_KEY);
  }

  /**
   * Cross-tab coordination lock so multiple open browser tabs do NOT retry the same queue simultaneously.
   */
  acquireFlushLock(tabId: string, ttlMs = 15_000): boolean {
    const now = this.now();
    const raw = this.storage.getItem(FLUSH_LOCK_STORAGE_KEY);
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as { tabId?: string; expiresAt?: number };
        if (
          parsed &&
          parsed.tabId &&
          parsed.tabId !== tabId &&
          typeof parsed.expiresAt === 'number' &&
          parsed.expiresAt > now
        ) {
          return false;
        }
      } catch {
        // Corrupt lock — safe to take over
      }
    }
    this.storage.setItem(
      FLUSH_LOCK_STORAGE_KEY,
      JSON.stringify({ tabId, expiresAt: now + Math.max(1000, ttlMs) })
    );
    // Re-read to verify ownership in case of concurrent tab race
    const verify = this.storage.getItem(FLUSH_LOCK_STORAGE_KEY);
    if (!verify) return true;
    try {
      const check = JSON.parse(verify) as { tabId?: string };
      return check.tabId === tabId;
    } catch {
      return true;
    }
  }

  releaseFlushLock(tabId: string): void {
    const raw = this.storage.getItem(FLUSH_LOCK_STORAGE_KEY);
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw) as { tabId?: string };
      if (parsed?.tabId === tabId) {
        this.storage.removeItem(FLUSH_LOCK_STORAGE_KEY);
      }
    } catch {
      this.storage.removeItem(FLUSH_LOCK_STORAGE_KEY);
    }
  }

  /**
   * Idempotently enqueues an order (deduped by order.id) without creating duplicates.
   */
  enqueue(
    order: Order,
    rawItems?: RawCheckoutItem[],
    initialError?: {
      kind: OrderSyncErrorKind;
      code?: string;
      message?: string;
      retryAfterMs?: number;
      remoteBackupSent?: boolean;
    }
  ): PendingOrderEntry {
    const now = this.now();
    const entries = this.readEntries();
    const existingIdx = entries.findIndex((e) => e.order.id === order.id);
    const existing = existingIdx >= 0 ? entries[existingIdx] : null;

    const attempts = existing ? existing.attempts + 1 : initialError ? 1 : 0;
    const kind = initialError?.kind;

    let status: PendingOrderStatus = 'pending';
    let nextRetryAt = now;

    if (kind === 'permanent') {
      status = 'permanent_error';
      nextRetryAt = Number.MAX_SAFE_INTEGER;
    } else if (kind === 'quota') {
      status = 'quota_paused';
      const jitter = Math.floor(Math.random() * 15_000);
      const cooldownMs = Math.min(
        QUOTA_COOLDOWN_MAX_MS,
        QUOTA_COOLDOWN_BASE_MS * Math.min(2, Math.max(1, attempts)) + jitter
      );
      nextRetryAt = this.setWriteQuotaCooldown(cooldownMs);
    } else if (kind === 'rate_limited') {
      status = 'pending';
      const baseDelay = Math.max(
        initialError?.retryAfterMs || 20_000,
        BACKOFF_SCHEDULE_MS[Math.min(Math.max(0, attempts - 1), BACKOFF_SCHEDULE_MS.length - 1)]
      );
      const jitter = Math.floor(baseDelay * 0.15 * Math.random());
      nextRetryAt = now + baseDelay + jitter;
    } else if (kind === 'transient') {
      status = 'pending';
      const baseDelay =
        BACKOFF_SCHEDULE_MS[Math.min(Math.max(0, attempts - 1), BACKOFF_SCHEDULE_MS.length - 1)];
      const jitter = Math.floor(baseDelay * 0.15 * Math.random());
      nextRetryAt = now + baseDelay + jitter;
    }

    const entry: PendingOrderEntry = {
      order,
      rawItems:
        Array.isArray(rawItems) && rawItems.length > 0
          ? rawItems
          : existing?.rawItems || deriveRawItemsFromOrder(order),
      attempts,
      nextRetryAt,
      createdAt: existing?.createdAt || now,
      lastAttemptAt: initialError ? now : existing?.lastAttemptAt,
      lastErrorKind: kind || existing?.lastErrorKind,
      lastErrorCode: initialError?.code || existing?.lastErrorCode,
      lastErrorMessage: initialError?.message
        ? initialError.message.slice(0, 240)
        : existing?.lastErrorMessage,
      remoteBackupSent:
        typeof initialError?.remoteBackupSent === 'boolean'
          ? initialError.remoteBackupSent
          : existing?.remoteBackupSent,
      status,
    };

    const nextEntries =
      existingIdx >= 0
        ? entries.map((e, i) => (i === existingIdx ? entry : e))
        : [...entries, entry];
    this.writeEntries(nextEntries);
    return entry;
  }

  /**
   * Updates an existing entry after a retry failure without silently discarding permanent errors.
   */
  recordAttemptFailure(
    orderId: string,
    error: {
      kind: OrderSyncErrorKind;
      code?: string;
      message?: string;
      retryAfterMs?: number;
      remoteBackupSent?: boolean;
    }
  ): PendingOrderEntry | null {
    const entries = this.readEntries();
    const existing = entries.find((e) => e.order.id === orderId);
    if (!existing) return null;
    return this.enqueue(existing.order, existing.rawItems, error);
  }

  /**
   * Immediately removes synced or explicitly dismissed order (purging PII from browser storage).
   */
  remove(orderId: string): boolean {
    const entries = this.readEntries();
    const next = entries.filter((e) => e.order.id !== orderId);
    if (next.length === entries.length) return false;
    this.writeEntries(next);
    return true;
  }

  /**
   * Returns entries eligible for retry right now, respecting exponential backoff,
   * global write-quota cooldown, and never auto-retrying permanent_error entries.
   */
  getDueEntries(options?: { ignoreCooldown?: boolean }): PendingOrderEntry[] {
    const now = this.now();
    if (!options?.ignoreCooldown && this.isWriteQuotaCooldownActive()) {
      return [];
    }

    return this.readEntries().filter((entry) => {
      if (entry.status === 'permanent_error') return false;
      if (options?.ignoreCooldown) return true;
      return entry.nextRetryAt <= now;
    });
  }

  /**
   * Returns the earliest timestamp when a retryable entry will become due,
   * or `null` when no retryable entries exist (so callers schedule 0 timers when empty).
   */
  getNextDueTimestamp(): number | null {
    const retryable = this.readEntries().filter((e) => e.status !== 'permanent_error');
    if (retryable.length === 0) return null;

    const cooldownUntil = this.getWriteCooldownUntil();
    const earliestEntryTs = Math.min(...retryable.map((e) => e.nextRetryAt || 0));
    return Math.max(earliestEntryTs, cooldownUntil);
  }

  /**
   * Returns permanent-error entries retained for explicit diagnostic visibility (never silently dropped).
   */
  getPermanentErrorEntries(): PendingOrderEntry[] {
    return this.readEntries().filter((e) => e.status === 'permanent_error');
  }

  clearAll(): void {
    this.storage.removeItem(PENDING_ORDERS_STORAGE_KEY);
    this.clearWriteQuotaCooldown();
    this.storage.removeItem(FLUSH_LOCK_STORAGE_KEY);
  }
}

export const pendingOrderQueue = new PendingOrderQueue();
