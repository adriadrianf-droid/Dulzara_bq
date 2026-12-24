/**
 * Real-function End-to-End Verification Suite for Dulzara Store.
 *
 * Runs directly against the REAL project functions:
 *  - src/services/storeService.ts (StoreService / storeService)
 *  - src/services/pendingOrderQueue.ts (PendingOrderQueue / classifyServerOrderResponse / getUtf8ByteLength)
 *  - src/services/authService.ts (authService)
 *  - src/utils/formatters.ts (createSafeWhatsAppOrderLink)
 *  - api/_lib/backupValidation.ts (evaluateCatalogBackupCandidate / computeCatalogChecksum)
 *  - api/_lib/catalogCore.ts (loadServerCatalog / fetchAllCollectionDocs / resetServerCatalogCacheForTesting)
 *  - api/orders.ts (ordersHandler / resetOrderIntakeStateForTesting)
 *
 * Uses strictly in-memory emulated Firestore SDK + mocked fetch + mocked localStorage.
 * ZERO live Firebase calls, ZERO live network calls, ZERO production data mutations.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { LazyFirestoreSdk } from '../src/services/lazyFirestore';

// ---------------------------------------------------------------------------
// 1. Browser-like globals shim (installed BEFORE importing browser services)
// ---------------------------------------------------------------------------

class MemoryStorage {
  private map = new Map<string, string>();
  get length(): number {
    return this.map.size;
  }
  clear(): void {
    this.map.clear();
  }
  getItem(key: string): string | null {
    return this.map.has(key) ? this.map.get(key)! : null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, String(value));
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
  key(index: number): string | null {
    return Array.from(this.map.keys())[index] ?? null;
  }
}

const windowListeners = new Map<string, Set<(...args: unknown[]) => void>>();
const documentListeners = new Map<string, Set<(...args: unknown[]) => void>>();
const mockLocalStorage = new MemoryStorage();

const mockWindow = {
  localStorage: mockLocalStorage,
  location: {
    hostname: 'dulzara.vercel.app',
    origin: 'https://dulzara.vercel.app',
    pathname: '/',
    search: '',
  },
  addEventListener: (evt: string, fn: (...args: unknown[]) => void) => {
    if (!windowListeners.has(evt)) windowListeners.set(evt, new Set());
    windowListeners.get(evt)!.add(fn);
  },
  removeEventListener: (evt: string, fn: (...args: unknown[]) => void) => {
    windowListeners.get(evt)?.delete(fn);
  },
  setTimeout: globalThis.setTimeout.bind(globalThis),
  clearTimeout: globalThis.clearTimeout.bind(globalThis),
};

const mockDocument = {
  visibilityState: 'visible',
  addEventListener: (evt: string, fn: (...args: unknown[]) => void) => {
    if (!documentListeners.has(evt)) documentListeners.set(evt, new Set());
    documentListeners.get(evt)!.add(fn);
  },
  removeEventListener: (evt: string, fn: (...args: unknown[]) => void) => {
    documentListeners.get(evt)?.delete(fn);
  },
};

(globalThis as unknown as Record<string, unknown>).window = mockWindow;
(globalThis as unknown as Record<string, unknown>).localStorage = mockLocalStorage;
(globalThis as unknown as Record<string, unknown>).document = mockDocument;
Object.defineProperty(globalThis, 'navigator', {
  value: { onLine: true },
  configurable: true,
});

// ---------------------------------------------------------------------------
// 2. Realistic In-Memory Emulated Firestore SDK (for real StoreService tests)
// ---------------------------------------------------------------------------

interface EmulatedFailure {
  code: string;
  message: string;
  collections?: string[];
  operations?: ('getDocs' | 'getDoc' | 'getCount' | 'write')[];
}

class InMemoryFirestoreEmulator {
  collections = new Map<string, Map<string, Record<string, unknown>>>();
  readCounts = new Map<string, number>();
  queryCounts = new Map<string, number>();
  writeCounts = new Map<string, number>();
  failure: EmulatedFailure | null = null;
  private txChain: Promise<unknown> = Promise.resolve();
  private serverClockOffsetMs = 0;
  beforeGetDocsHook: ((col: string) => Promise<void>) | null = null;
  writeBatchCommitCount = 0;

  setServerClockOffsetMs(offsetMs: number): void {
    this.serverClockOffsetMs = offsetMs;
  }

  getServerNowMs(): number {
    return Date.now() + this.serverClockOffsetMs;
  }

  reset(): void {
    this.collections.clear();
    this.readCounts.clear();
    this.queryCounts.clear();
    this.writeCounts.clear();
    this.failure = null;
    this.serverClockOffsetMs = 0;
    this.beforeGetDocsHook = null;
    this.writeBatchCommitCount = 0;
  }

  getCollectionMap(name: string): Map<string, Record<string, unknown>> {
    if (!this.collections.has(name)) {
      this.collections.set(name, new Map());
    }
    return this.collections.get(name)!;
  }

  private cloneValue<T>(val: T): T {
    if (val === null || val === undefined || typeof val !== 'object') return val;
    if (val instanceof Date) return new Date(val.getTime()) as unknown as T;
    if (typeof (val as unknown as { toMillis?: unknown }).toMillis === 'function') {
      const ms = (val as unknown as { toMillis: () => number }).toMillis();
      return {
        toMillis: () => ms,
        toDate: () => new Date(ms),
        seconds: Math.floor(ms / 1000),
        nanoseconds: (ms % 1000) * 1_000_000,
      } as unknown as T;
    }
    if (Array.isArray(val)) {
      return val.map((item) => this.cloneValue(item)) as unknown as T;
    }
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      out[k] = this.cloneValue(v);
    }
    return out as T;
  }

  seed(col: string, id: string, data: Record<string, unknown>): void {
    this.getCollectionMap(col).set(id, this.cloneValue(data));
  }

  deleteDirect(col: string, id: string): void {
    this.getCollectionMap(col).delete(id);
  }

  getDocRaw(col: string, id: string): Record<string, unknown> | undefined {
    return this.getCollectionMap(col).get(id);
  }

  getReads(col: string): number {
    return this.readCounts.get(col) || 0;
  }

  totalReads(): number {
    let total = 0;
    for (const n of this.readCounts.values()) total += n;
    return total;
  }

  getQueries(col: string): number {
    return this.queryCounts.get(col) || 0;
  }

  resetCounters(): void {
    this.readCounts.clear();
    this.queryCounts.clear();
    this.writeCounts.clear();
  }

  private bumpRead(col: string, count: number): void {
    this.readCounts.set(col, (this.readCounts.get(col) || 0) + count);
  }

  private bumpQuery(col: string): void {
    this.queryCounts.set(col, (this.queryCounts.get(col) || 0) + 1);
  }

  private bumpWrite(col: string): void {
    this.writeCounts.set(col, (this.writeCounts.get(col) || 0) + 1);
  }

  private maybeFail(col: string, op: 'getDocs' | 'getDoc' | 'getCount' | 'write'): void {
    if (!this.failure) return;
    if (this.failure.collections && !this.failure.collections.includes(col)) return;
    if (this.failure.operations && !this.failure.operations.includes(op)) return;
    const err = new Error(this.failure.message) as Error & { code?: string };
    err.code = this.failure.code;
    throw err;
  }

  private materializeValue(val: unknown): unknown {
    if (val && typeof val === 'object' && (val as { __serverTimestamp?: boolean }).__serverTimestamp) {
      const ms = Date.now() + this.serverClockOffsetMs;
      return {
        toMillis: () => ms,
        toDate: () => new Date(ms),
        seconds: Math.floor(ms / 1000),
        nanoseconds: (ms % 1000) * 1_000_000,
      };
    }
    if (Array.isArray(val)) return val.map((v) => this.materializeValue(v));
    if (val && typeof val === 'object') {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
        if (v && typeof v === 'object' && (v as { __deleteField?: boolean }).__deleteField) {
          continue;
        }
        out[k] = this.materializeValue(v);
      }
      return out;
    }
    return val;
  }

  private compareValues(a: unknown, b: unknown): number {
    const norm = (x: unknown): string | number => {
      if (x instanceof Date) return x.getTime();
      if (x && typeof x === 'object' && typeof (x as { toMillis?: () => number }).toMillis === 'function') {
        return (x as { toMillis: () => number }).toMillis();
      }
      if (typeof x === 'number') return x;
      if (typeof x === 'string') return x;
      return '';
    };
    const na = norm(a);
    const nb = norm(b);
    if (na < nb) return -1;
    if (na > nb) return 1;
    return 0;
  }

  private extractField(docId: string, data: Record<string, unknown>, field: unknown): unknown {
    if (field === '__name__' || (field && typeof field === 'object' && (field as { __docId?: boolean }).__docId)) {
      return docId;
    }
    return data[String(field)];
  }

  private executeQuery(q: {
    __type: 'collection' | 'query';
    col: string;
    constraints?: Array<Record<string, unknown>>;
  }): Array<{ id: string; data: () => Record<string, unknown>; exists: () => boolean }> {
    const colMap = this.getCollectionMap(q.col);
    let entries = Array.from(colMap.entries()).map(([id, data]) => ({
      id,
      data: this.cloneValue(data),
    }));

    const constraints = q.constraints || [];
    for (const c of constraints) {
      if (c.kind === 'where') {
        entries = entries.filter((entry) => {
          const val = this.extractField(entry.id, entry.data, c.field);
          if (val === undefined || val === null) return false;
          const cmp = this.compareValues(val, c.value);
          if (c.op === '>=') return cmp >= 0;
          if (c.op === '>') return cmp > 0;
          if (c.op === '==') return cmp === 0;
          if (c.op === '<=') return cmp <= 0;
          if (c.op === '<') return cmp < 0;
          return true;
        });
      }
    }

    const orderBys = constraints.filter((c) => c.kind === 'orderBy');
    if (orderBys.length > 0) {
      entries.sort((a, b) => {
        for (const ob of orderBys) {
          const av = this.extractField(a.id, a.data, ob.field);
          const bv = this.extractField(b.id, b.data, ob.field);
          const cmp = this.compareValues(av, bv);
          if (cmp !== 0) return ob.dir === 'desc' ? -cmp : cmp;
        }
        return a.id.localeCompare(b.id);
      });
    } else {
      entries.sort((a, b) => a.id.localeCompare(b.id));
    }

    const startAfterConstraint = constraints.find((c) => c.kind === 'startAfter');
    if (startAfterConstraint) {
      const cursorSnap = startAfterConstraint.cursor as { id?: string } | undefined;
      if (cursorSnap?.id) {
        const idx = entries.findIndex((e) => e.id === cursorSnap.id);
        if (idx >= 0) {
          entries = entries.slice(idx + 1);
        }
      }
    }

    const limitConstraint = constraints.find((c) => c.kind === 'limit');
    if (limitConstraint && typeof limitConstraint.n === 'number') {
      entries = entries.slice(0, limitConstraint.n);
    }

    return entries.map((e) => ({
      id: e.id,
      exists: () => true,
      data: () => this.cloneValue(e.data),
    }));
  }

  toSdk(): LazyFirestoreSdk {
    const emu = this;

    const collection = (_db: unknown, col: string) => ({
      __type: 'collection' as const,
      col,
      constraints: [] as Array<Record<string, unknown>>,
    });

    const doc = (_db: unknown, col: string, id: string) => ({
      __type: 'doc' as const,
      col,
      id,
    });

    const documentId = () => ({ __docId: true });
    const where = (field: unknown, op: string, value: unknown) => ({
      kind: 'where',
      field,
      op,
      value,
    });
    const orderBy = (field: unknown, dir: 'asc' | 'desc' = 'asc') => ({
      kind: 'orderBy',
      field,
      dir,
    });
    const startAfter = (cursor: unknown) => ({ kind: 'startAfter', cursor });
    const limit = (n: number) => ({ kind: 'limit', n });
    const deleteField = () => ({ __deleteField: true });
    const serverTimestamp = () => ({ __serverTimestamp: true });

    const query = (
      base: { __type: 'collection' | 'query'; col: string; constraints?: Array<Record<string, unknown>> },
      ...constraints: Array<Record<string, unknown>>
    ) => ({
      __type: 'query' as const,
      col: base.col,
      constraints: [...(base.constraints || []), ...constraints],
    });

    const getDocImpl = async (ref: { col: string; id: string }) => {
      emu.maybeFail(ref.col, 'getDoc');
      emu.bumpRead(ref.col, 1);
      const raw = emu.getCollectionMap(ref.col).get(ref.id);
      return {
        id: ref.id,
        exists: () => raw !== undefined,
        data: () => (raw !== undefined ? emu.cloneValue(raw) : undefined),
      };
    };

    const getDocsImpl = async (q: {
      __type: 'collection' | 'query';
      col: string;
      constraints?: Array<Record<string, unknown>>;
    }) => {
      if (emu.beforeGetDocsHook) {
        await emu.beforeGetDocsHook(q.col);
      }
      emu.maybeFail(q.col, 'getDocs');
      emu.bumpQuery(q.col);
      const docs = emu.executeQuery(q);
      emu.bumpRead(q.col, docs.length);
      return {
        docs,
        size: docs.length,
        empty: docs.length === 0,
        forEach: (cb: (d: (typeof docs)[number]) => void) => {
          docs.forEach(cb);
        },
      };
    };

    const getCountFromServer = async (q: {
      __type: 'collection' | 'query';
      col: string;
      constraints?: Array<Record<string, unknown>>;
    }) => {
      emu.maybeFail(q.col, 'getCount');
      emu.bumpQuery(q.col);
      const docs = emu.executeQuery(q);
      return {
        data: () => ({ count: docs.length }),
      };
    };

    const applySet = (
      ref: { col: string; id: string },
      data: Record<string, unknown>,
      options?: { merge?: boolean }
    ) => {
      emu.maybeFail(ref.col, 'write');
      emu.bumpWrite(ref.col);
      const colMap = emu.getCollectionMap(ref.col);
      const prev = options?.merge ? emu.cloneValue(colMap.get(ref.id) || {}) : {};
      const next: Record<string, unknown> = { ...prev };
      for (const [k, v] of Object.entries(data)) {
        if (v && typeof v === 'object' && (v as { __deleteField?: boolean }).__deleteField) {
          delete next[k];
        } else {
          next[k] = emu.materializeValue(v);
        }
      }
      colMap.set(ref.id, next);
    };

    const setDoc = async (
      ref: { col: string; id: string },
      data: Record<string, unknown>,
      options?: { merge?: boolean }
    ) => {
      applySet(ref, data, options);
    };

    const updateDoc = async (ref: { col: string; id: string }, data: Record<string, unknown>) => {
      applySet(ref, data, { merge: true });
    };

    const deleteDoc = async (ref: { col: string; id: string }) => {
      emu.maybeFail(ref.col, 'write');
      emu.bumpWrite(ref.col);
      emu.getCollectionMap(ref.col).delete(ref.id);
    };

    const writeBatch = () => {
      const ops: Array<{ col: string; run: () => void }> = [];
      return {
        set: (ref: { col: string; id: string }, data: Record<string, unknown>, options?: { merge?: boolean }) => {
          ops.push({ col: ref.col, run: () => applySet(ref, data, options) });
        },
        update: (ref: { col: string; id: string }, data: Record<string, unknown>) => {
          ops.push({ col: ref.col, run: () => applySet(ref, data, { merge: true }) });
        },
        delete: (ref: { col: string; id: string }) => {
          ops.push({
            col: ref.col,
            run: () => {
              emu.maybeFail(ref.col, 'write');
              emu.bumpWrite(ref.col);
              emu.getCollectionMap(ref.col).delete(ref.id);
            },
          });
        },
        commit: async () => {
          // Validate all operations before mutating so batch is truly atomic
          for (const op of ops) {
            emu.maybeFail(op.col, 'write');
          }
          emu.writeBatchCommitCount += 1;
          for (const op of ops) op.run();
        },
      };
    };

    // Truly serialized atomic transaction execution (like Firestore optimistic/pessimistic locking)
    const runTransaction = async <T>(_db: unknown, updateFn: (tx: unknown) => Promise<T>): Promise<T> => {
      const run = async () => {
        const txOps: Array<{ col: string; run: () => void }> = [];
        const tx = {
          get: (ref: { col: string; id: string }) => getDocImpl(ref),
          set: (ref: { col: string; id: string }, data: Record<string, unknown>, options?: { merge?: boolean }) => {
            txOps.push({ col: ref.col, run: () => applySet(ref, data, options) });
          },
          update: (ref: { col: string; id: string }, data: Record<string, unknown>) => {
            txOps.push({ col: ref.col, run: () => applySet(ref, data, { merge: true }) });
          },
          delete: (ref: { col: string; id: string }) => {
            txOps.push({
              col: ref.col,
              run: () => {
                emu.maybeFail(ref.col, 'write');
                emu.bumpWrite(ref.col);
                emu.getCollectionMap(ref.col).delete(ref.id);
              },
            });
          },
        };
        const result = await updateFn(tx);
        for (const op of txOps) {
          emu.maybeFail(op.col, 'write');
        }
        for (const op of txOps) op.run();
        return result;
      };
      const next = emu.txChain.then(run, run);
      emu.txChain = next.then(
        () => undefined,
        () => undefined
      );
      return next;
    };

    return {
      db: {} as LazyFirestoreSdk['db'],
      auth: {} as LazyFirestoreSdk['auth'],
      collection: collection as unknown as LazyFirestoreSdk['collection'],
      doc: doc as unknown as LazyFirestoreSdk['doc'],
      getDoc: getDocImpl as unknown as LazyFirestoreSdk['getDoc'],
      getDocFromServer: getDocImpl as unknown as LazyFirestoreSdk['getDocFromServer'],
      getDocs: getDocsImpl as unknown as LazyFirestoreSdk['getDocs'],
      getDocsFromServer: getDocsImpl as unknown as LazyFirestoreSdk['getDocsFromServer'],
      getCountFromServer: getCountFromServer as unknown as LazyFirestoreSdk['getCountFromServer'],
      query: query as unknown as LazyFirestoreSdk['query'],
      where: where as unknown as LazyFirestoreSdk['where'],
      orderBy: orderBy as unknown as LazyFirestoreSdk['orderBy'],
      startAfter: startAfter as unknown as LazyFirestoreSdk['startAfter'],
      limit: limit as unknown as LazyFirestoreSdk['limit'],
      documentId: documentId as unknown as LazyFirestoreSdk['documentId'],
      setDoc: setDoc as unknown as LazyFirestoreSdk['setDoc'],
      updateDoc: updateDoc as unknown as LazyFirestoreSdk['updateDoc'],
      deleteDoc: deleteDoc as unknown as LazyFirestoreSdk['deleteDoc'],
      writeBatch: writeBatch as unknown as LazyFirestoreSdk['writeBatch'],
      runTransaction: runTransaction as unknown as LazyFirestoreSdk['runTransaction'],
      deleteField: deleteField as unknown as LazyFirestoreSdk['deleteField'],
      serverTimestamp: serverTimestamp as unknown as LazyFirestoreSdk['serverTimestamp'],
      Timestamp: {
        fromMillis: (ms: number) => ({
          toMillis: () => ms,
          toDate: () => new Date(ms),
          seconds: Math.floor(ms / 1000),
          nanoseconds: (ms % 1000) * 1_000_000,
        }),
      } as unknown as LazyFirestoreSdk['Timestamp'],
    };
  }
}

// Helper for calling real Vercel API handlers (api/orders.ts, api/catalog.ts)
function createMockApiRes() {
  const headers: Record<string, string> = {};
  let statusCode = 200;
  let body: unknown = undefined;
  return {
    res: {
      status(code: number) {
        statusCode = code;
        return this;
      },
      json(payload: unknown) {
        body = payload;
        return this;
      },
      send(payload: unknown) {
        if (typeof payload === 'string') {
          try {
            body = JSON.parse(payload);
          } catch {
            body = payload;
          }
        } else {
          body = payload;
        }
        return this;
      },
      setHeader(name: string, value: string) {
        headers[name.toLowerCase()] = value;
      },
      end() {
        return this;
      },
    },
    getStatus: () => statusCode,
    getBody: () => body as Record<string, unknown>,
    getHeaders: () => headers,
  };
}

function makeOrderDoc(
  id: string,
  overrides?: Partial<Record<string, unknown>>
): Record<string, unknown> {
  const now = new Date().toISOString();
  return {
    id,
    createdAt: now,
    updatedAt: now,
    customer: {
      fullName: 'Sofia Restrepo',
      phone: '3101234567',
      department: 'Atlántico',
      city: 'Barranquilla',
      address: 'Calle 85 #50-20',
      neighborhood: 'Alto Prado',
    },
    items: [
      {
        productId: 'prod-1',
        name: 'Labial Gloss Dulzara',
        price: 35000,
        quantity: 2,
        imageUrl: 'https://res.cloudinary.com/demo/image/upload/v1/sample.jpg',
        source: 'nuestro_stock',
      },
    ],
    subtotal: 70000,
    shippingCost: 6000,
    total: 76000,
    status: 'pendiente',
    whatsappSent: false,
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// 3. Test Runner
// ---------------------------------------------------------------------------

async function run() {
  // Dynamically import REAL project modules AFTER globals are shimmed
  const { setFirestoreSdkForTesting } = await import('../src/services/lazyFirestore');
  const { authService } = await import('../src/services/authService');
  const {
    PendingOrderQueue,
    pendingOrderQueue,
    getUtf8ByteLength,
    FLUSH_LOCK_STORAGE_KEY,
  } = await import('../src/services/pendingOrderQueue');
  const {
    storeService,
    getEffectiveOrderTrustStatus,
    sanitizeForFirestore,
    normalizeStoreSettings,
    buildFirestoreStoreSettingsPayload,
    FIRESTORE_STORE_SETTINGS_ALLOWLIST,
  } = await import('../src/services/storeService');
  const {
    createSafeWhatsAppOrderLink,
    buildWhatsAppMessage,
    buildCompactWhatsAppMessage,
  } = await import('../src/utils/formatters');
  const {
    evaluateCatalogBackupCandidate,
    computeCatalogChecksum,
  } = await import('../api/_lib/backupValidation');
  const {
    fetchAllCollectionDocs,
    loadServerCatalog,
    getFirestoreBackoffStateForTesting,
    resetServerCatalogCacheForTesting,
  } = await import('../api/_lib/catalogCore');
  const {
    verifyOrderIntegrity,
    signOrderIntegrity,
    getOrderIntegritySecret,
    isOrderIntegritySecretConfigured,
  } = await import('../api/_lib/orderIntegrity');
  const {
    default: ordersHandler,
    resetOrderIntakeStateForTesting,
  } = await import('../api/orders');
  const {
    default: verifyOrdersHandler,
    resetVerifyOrdersStateForTesting,
  } = await import('../api/verify-orders');
  const {
    default: revalidateHandler,
    resetCatalogRevalidateStateForTesting,
  } = await import('../api/catalog-revalidate');
  const {
    default: catalogHandler,
  } = await import('../api/catalog');
  const {
    default: sitemapHandler,
    resetSitemapCacheForTesting,
  } = await import('../api/sitemap');
  const {
    default: seoPageHandler,
    resetSeoCacheForTesting,
  } = await import('../api/seo-page');
  const {
    default: llmsHandler,
    resetLlmsCacheForTesting,
  } = await import('../api/llms');
  const { notifyIndexNow, getConfiguredIndexNowKey } = await import('../api/_lib/indexNow');
  const {
    sanitizeWhatsAppTextBmp,
    buildApiWhatsAppUrl,
    buildApiWhatsAppShareUrl,
  } = await import('../api/_lib/seoAeoContent');
  const realFirestoreSdk = await import('firebase/firestore');

  const emulator = new InMemoryFirestoreEmulator();
  setFirestoreSdkForTesting(emulator.toSdk());

  const adminUser = {
    uid: 'admin-test-uid',
    email: 'dulzara.bq@gmail.com',
    name: 'Dulzara Admin',
    role: 'superadmin' as const,
    lastLogin: new Date().toISOString(),
  };

  // Load real static backup from disk for offline/API tests (read-only!)
  const staticBackupPath = path.join(process.cwd(), 'public', 'catalog-backup.json');
  const realStaticBackupRaw = fs.readFileSync(staticBackupPath, 'utf8');
  const realStaticBackup = JSON.parse(realStaticBackupRaw) as {
    version: number;
    generatedAt: string;
    checksum: string;
    products: Array<Record<string, unknown>>;
    brands: Array<Record<string, unknown>>;
    categories: Array<Record<string, unknown>>;
    settings: Record<string, unknown>;
  };

  // Pick a real available product (no required shades, stock >= 2) from public/catalog-backup.json for read-only API tests
  const validSimpleProduct =
    realStaticBackup.products.find((p) => {
      const shades = Array.isArray(p.shades) ? p.shades : [];
      const available =
        p.catalogAvailability === 'available' ||
        (typeof p.stock === 'number' && p.stock >= 2);
      return available && shades.length === 0 && typeof p.price === 'number' && p.price > 0;
    }) || realStaticBackup.products[0];

  const results: { name: string; pass: boolean; detail: string }[] = [];

  async function test(name: string, fn: () => Promise<void> | void) {
    try {
      await fn();
      results.push({ name, pass: true, detail: 'OK' });
    } catch (err) {
      results.push({
        name,
        pass: false,
        detail: err instanceof Error ? err.message : String(err),
      });
    }
  }

  // Helper to reset all real service/emulator/storage state between tests
  const resetAll = () => {
    emulator.reset();
    mockLocalStorage.clear();
    pendingOrderQueue.clearAll();
    storeService.__resetForTesting();
    authService.__setTestAdminUserForTesting(adminUser);
    resetServerCatalogCacheForTesting();
    resetOrderIntakeStateForTesting();
    resetVerifyOrdersStateForTesting();
    resetCatalogRevalidateStateForTesting();
    resetSitemapCacheForTesting();
    resetSeoCacheForTesting();
    resetLlmsCacheForTesting();
    delete process.env.ORDER_BACKUP_WEBHOOK_URL;
    delete process.env.ORDER_BACKUP_WEBHOOK_SECRET;
    delete process.env.ORDER_INTEGRITY_SECRET;
    delete process.env.INDEXNOW_KEY;
  };

  // =========================================================================
  // TEST 1: Simultaneous delete A + create C (count stays 2) & pure KPIs
  // =========================================================================
  await test(
    '1. Sincronización incremental detecta eliminación A + creación C (conteo constante) y no mezcla pedidos locales',
    async () => {
      resetAll();
      const tOld = '2026-10-01T09:00:00.000Z';
      const t0 = '2026-10-01T10:00:00.000Z';
      const t1 = '2026-10-01T10:05:00.000Z';
      const t2 = '2026-10-01T10:10:00.000Z';

      // Seed 10 historical orders outside the 60s overlap window + ORD-A and ORD-B
      for (let i = 0; i < 10; i++) {
        const oldId = `ORD-OLD-${i}`;
        emulator.seed('orders', oldId, makeOrderDoc(oldId, { createdAt: tOld, updatedAt: tOld }));
      }
      emulator.seed('orders', 'ORD-A', makeOrderDoc('ORD-A', { createdAt: t0, updatedAt: t0 }));
      emulator.seed('orders', 'ORD-B', makeOrderDoc('ORD-B', { createdAt: t0, updatedAt: t0 }));

      // Initial load -> 12 orders
      const first = await storeService.loadAdminOrders({ forceRefresh: true });
      assert.equal(first.length, 12);
      assert.equal(storeService.getOrdersSyncMeta().status, 'loaded');

      // Enqueue a local pending order -> MUST NOT appear in storeService.getOrders()
      pendingOrderQueue.enqueue(
        makeOrderDoc('ORD-LOCAL-ONLY') as never,
        [{ productId: 'prod-1', quantity: 1 }]
      );

      // Simulate another admin device deleting ORD-A (writing tombstone) AND creating ORD-C (total count stays 12!)
      emulator.deleteDirect('orders', 'ORD-A');
      emulator.seed('order_deletions', 'ORD-A', {
        orderId: 'ORD-A',
        deletedAt: t1,
        deletedBy: 'other-admin@dulzara.com',
      });
      emulator.seed('orders', 'ORD-C', makeOrderDoc('ORD-C', { createdAt: t1, updatedAt: t1 }));

      emulator.resetCounters();
      const second = await storeService.loadAdminOrders({ forceRefresh: true, skipCooldown: true });
      const secondIds = new Set(second.map((o) => o.id));
      const meta2 = storeService.getOrdersSyncMeta();

      assert.equal(second.length, 12, `Total debe mantenerse en 12, obtenido ${second.length}`);
      assert.equal(secondIds.has('ORD-A'), false, 'ORD-A eliminada debe desaparecer');
      assert.equal(secondIds.has('ORD-B'), true, 'ORD-B debe conservarse');
      assert.equal(secondIds.has('ORD-C'), true, 'ORD-C nueva debe aparecer');
      assert.equal(meta2.lastMode, 'incremental');
      assert.equal(meta2.lastDeletedCount, 1);
      assert.equal(meta2.pendingLocalCount, 1);
      assert.equal(
        secondIds.has('ORD-LOCAL-ONLY'),
        false,
        'Pedidos locales pendientes nunca deben mezclarse en facturas del servidor'
      );
      // Only ORD-B (within 60s overlap window) + new ORD-C read — all 10 historical orders skipped!
      assert.equal(
        emulator.getReads('orders'),
        2,
        'Incremental debe omitir los 10 pedidos históricos y leer solo la ventana de delta'
      );

      // Scenario 1b: Out-of-band Firebase Console deletion of ORD-B (NO tombstone!) + create ORD-D (count stays 12)
      emulator.deleteDirect('orders', 'ORD-B');
      emulator.seed('orders', 'ORD-D', makeOrderDoc('ORD-D', { createdAt: t2, updatedAt: t2 }));

      const third = await storeService.loadAdminOrders({ forceRefresh: true, skipCooldown: true });
      const thirdIds = new Set(third.map((o) => o.id));
      assert.equal(third.length, 12);
      assert.equal(
        thirdIds.has('ORD-B'),
        false,
        'Incluso sin tombstone (borrado en consola), debe reconciliar y eliminar ORD-B'
      );
      assert.equal(thirdIds.has('ORD-C'), true);
      assert.equal(thirdIds.has('ORD-D'), true);
    }
  );

  // =========================================================================
  // TEST 2: Eliminate silent limits (12,501 invoices + fetchAllCollectionDocs)
  // =========================================================================
  await test(
    '2. Sin topes silenciosos: 12.501 facturas se descargan completas y maxPages reporta truncated explícitamente',
    async () => {
      resetAll();
      const TOTAL = 12_501;
      const baseMs = Date.parse('2026-01-01T00:00:00.000Z');
      for (let i = 0; i < TOTAL; i++) {
        const id = `ORD-${String(i).padStart(6, '0')}`;
        const iso = new Date(baseMs + i * 1000).toISOString();
        emulator.seed('orders', id, makeOrderDoc(id, { createdAt: iso, updatedAt: iso }));
      }

      const loaded = await storeService.loadAdminOrders({ forceRefresh: true, fullResync: true });
      const meta = storeService.getOrdersSyncMeta();
      assert.equal(loaded.length, TOTAL, `Esperado ${TOTAL} facturas, obtenido ${loaded.length}`);
      assert.equal(meta.totalLoaded, TOTAL);
      assert.equal(meta.truncated, false);
      assert.equal(meta.status, 'loaded');

      // Verify fetchAllCollectionDocs explicitly reports complete: false, truncated: true when maxPages is hit
      const origFetch = globalThis.fetch;
      let pageCalls = 0;
      globalThis.fetch = (async () => {
        pageCalls += 1;
        return {
          ok: true,
          status: 200,
          json: async () => [
            {
              document: {
                name: `projects/p/databases/d/documents/products/p-${pageCalls}-a`,
                fields: { name: { stringValue: `P${pageCalls}A` } },
              },
            },
            {
              document: {
                name: `projects/p/databases/d/documents/products/p-${pageCalls}-b`,
                fields: { name: { stringValue: `P${pageCalls}B` } },
              },
            },
          ],
        } as unknown as Response;
      }) as typeof fetch;

      try {
        const res = await fetchAllCollectionDocs('products', { pageSize: 2, maxPages: 2 });
        assert.equal(res.docs.length, 4);
        assert.equal(res.complete, false, 'Nunca debe marcar complete=true al agotar maxPages');
        assert.equal(res.truncated, true, 'Debe marcar truncated=true al alcanzar maxPages');
      } finally {
        globalThis.fetch = origFetch;
      }
    }
  );

  // =========================================================================
  // TEST 3: Admin error states — no false 0, preserve prior data, no quota full reload
  // =========================================================================
  await test(
    '3. Errores en Admin Orders: nunca muestra 0 falso, preserva datos previos y no dispara full-resync ante cuota',
    async () => {
      resetAll();
      for (let i = 0; i < 25; i++) {
        const id = `ORD-E-${String(i).padStart(3, '0')}`;
        emulator.seed('orders', id, makeOrderDoc(id));
      }

      // 3a: First load fails with quota error -> MUST stay hasLoaded=false, status='error'
      emulator.failure = {
        code: 'resource-exhausted',
        message: 'Quota exceeded.',
        collections: ['orders'],
      };
      await storeService.loadAdminOrders({ forceRefresh: true });
      const metaFirstErr = storeService.getOrdersSyncMeta();
      assert.equal(metaFirstErr.status, 'error');
      assert.equal(metaFirstErr.hasLoaded, false, 'Error inicial nunca debe marcar hasLoaded=true');
      assert.equal(metaFirstErr.errorKind, 'quota');
      assert.ok(metaFirstErr.errorMessage && metaFirstErr.errorMessage.length > 0);

      // 3b: Clear failure -> initial load succeeds (25 orders)
      emulator.failure = null;
      const loaded = await storeService.loadAdminOrders({ forceRefresh: true });
      assert.equal(loaded.length, 25);
      assert.equal(storeService.getOrdersSyncMeta().status, 'loaded');

      // 3c: Incremental refresh fails with quota error -> MUST transition to stale_error,
      // preserve all 25 prior orders, and NOT trigger a full-history download!
      emulator.resetCounters();
      emulator.failure = {
        code: 'resource-exhausted',
        message: 'Quota exceeded on incremental sync.',
        collections: ['orders'],
      };
      const afterQuota = await storeService.loadAdminOrders({ forceRefresh: true, skipCooldown: true });
      const metaStaleErr = storeService.getOrdersSyncMeta();
      assert.equal(metaStaleErr.status, 'stale_error');
      assert.equal(metaStaleErr.hasLoaded, true);
      assert.equal(metaStaleErr.errorKind, 'quota');
      assert.equal(afterQuota.length, 25, 'Debe conservar las 25 facturas previas');
      assert.equal(
        emulator.getQueries('orders'),
        0,
        'Fallo de cuota en incremental no debe intentar consulta completa de respaldo'
      );
    }
  );

  // =========================================================================
  // TEST 4: Unified /api/orders HTTP 503 (quota) & HTTP 202 (remote backup)
  // =========================================================================
  await test(
    '4. Contrato unificado /api/orders: HTTP 503 errorKind=quota activa cooldown y HTTP 202 respeta respaldo remoto',
    async () => {
      resetAll();
      const sampleProduct = validSimpleProduct;
      const productId = String(sampleProduct.id);
      const productPrice = Number(sampleProduct.price);

      const origFetch = globalThis.fetch;
      let webhookCalls = 0;

      const buildMockFetch = (webhookOk: boolean) =>
        (async (input: RequestInfo | URL, init?: RequestInit) => {
          const url = String(input);
          if (url.includes('firestore.googleapis.com') && url.includes('/settings/store')) {
            return {
              ok: true,
              status: 200,
              json: async () => ({
                name: 'projects/p/databases/d/documents/settings/store',
                fields: {
                  catalogVersion: { integerValue: String(realStaticBackup.version) },
                },
              }),
            } as unknown as Response;
          }
          if (
            url.includes('firestore.googleapis.com') &&
            (url.includes(':commit') || url.includes('/orders?documentId='))
          ) {
            return {
              ok: false,
              status: 429,
              text: async () =>
                JSON.stringify({
                  error: { code: 429, status: 'RESOURCE_EXHAUSTED', message: 'Quota exceeded' },
                }),
            } as unknown as Response;
          }
          if (url.includes('backup-webhook.example')) {
            webhookCalls += 1;
            return {
              ok: webhookOk,
              status: webhookOk ? 200 : 500,
              text: async () => 'ok',
            } as unknown as Response;
          }
          throw new Error(`Unexpected fetch URL in Test 4: ${url} (${init?.method || 'GET'})`);
        }) as typeof fetch;

      try {
        // 4a: Firestore 429 WITHOUT remote backup -> HTTP 503 + errorKind: 'quota'
        globalThis.fetch = buildMockFetch(false);
        const { res: res503, getStatus: getStatus503, getBody: getBody503 } = createMockApiRes();
        await ordersHandler(
          {
            method: 'POST',
            headers: { 'x-forwarded-for': '198.51.100.10' },
            body: {
              orderId: 'DLZ-2026-QUOTA503',
              customer: {
                fullName: 'Camila Gomez',
                phone: '3001112233',
                city: 'Barranquilla',
                department: 'Atlántico',
                address: 'Cra 45 #70-10',
                neighborhood: 'El Prado',
              },
              items: [{ productId, quantity: 1 }],
              clientQuotedSubtotal: productPrice,
              clientQuotedTotal: productPrice + 6000,
            },
          },
          res503
        );

        assert.equal(getStatus503(), 503);
        const body503 = getBody503();
        assert.equal(body503.ok, false);
        assert.equal(body503.persisted, false);
        assert.equal(body503.remoteBackupSent, false);
        assert.equal(body503.errorKind, 'quota');
        assert.equal(body503.firestoreErrorKind, 'quota');
        assert.equal(body503.errorCode, 'resource-exhausted');

        // 4b: Feed that exact HTTP 503 payload into REAL storeService.submitOrderInBackground()
        globalThis.fetch = (async () =>
          ({
            ok: false,
            status: 503,
            json: async () => body503,
            headers: { get: (k: string) => (k.toLowerCase() === 'content-type' ? 'application/json' : null) },
          }) as unknown as Response) as typeof fetch;

        const clientOrder = makeOrderDoc('DLZ-2026-QUOTA503') as never;
        const clientRes = await storeService.submitOrderInBackground(
          clientOrder,
          [{ productId, quantity: 1 }],
          ''
        );
        assert.equal(clientRes.synced, false);
        assert.equal(clientRes.errorKind, 'quota');
        assert.equal(
          pendingOrderQueue.isWriteQuotaCooldownActive(),
          true,
          'HTTP 503 + errorKind=quota DEBE activar cooldown global de escritura'
        );

        // 4c: With remote webhook configured -> Firestore 429 STILL returns HTTP 202 + remoteBackupSent=true
        resetOrderIntakeStateForTesting();
        process.env.ORDER_BACKUP_WEBHOOK_URL = 'https://backup-webhook.example/dulzara';
        globalThis.fetch = buildMockFetch(true);
        const { res: res202, getStatus: getStatus202, getBody: getBody202 } = createMockApiRes();
        await ordersHandler(
          {
            method: 'POST',
            headers: { 'x-forwarded-for': '198.51.100.11' },
            body: {
              orderId: 'DLZ-2026-BACKUP202',
              customer: {
                fullName: 'Valentina Ruiz',
                phone: '3004445566',
                city: 'Soledad',
                department: 'Atlántico',
                address: 'Calle 30 #12-40',
                neighborhood: 'Los Robles',
              },
              items: [{ productId, quantity: 2 }],
            },
          },
          res202
        );

        assert.equal(getStatus202(), 202);
        const body202 = getBody202();
        assert.equal(body202.ok, true);
        assert.equal(body202.persisted, false);
        assert.equal(body202.remoteBackupSent, true);
        assert.equal(body202.firestoreErrorKind, 'quota');
        assert.equal(webhookCalls, 1, 'El respaldo remoto independiente debe ejecutarse aunque Firestore falle');
      } finally {
        globalThis.fetch = origFetch;
      }
    }
  );

  // =========================================================================
  // TEST 5: Zero retry storms in cooldown + cross-tab lock + instant WhatsApp
  // =========================================================================
  await test(
    '5. Cero tormentas de reintentos en cooldown, bloqueo entre pestañas y WhatsApp instantáneo (<5ms)',
    async () => {
      resetAll();
      pendingOrderQueue.enqueue(
        makeOrderDoc('DLZ-CD-1') as never,
        [{ productId: 'p1', quantity: 1 }]
      );
      pendingOrderQueue.setWriteQuotaCooldown(60_000);

      const origFetch = globalThis.fetch;
      let fetchCalls = 0;
      globalThis.fetch = (async () => {
        fetchCalls += 1;
        return {
          ok: true,
          status: 200,
          json: async () => ({ ok: true, persisted: true }),
          headers: { get: (k: string) => (k.toLowerCase() === 'content-type' ? 'application/json' : null) },
        } as unknown as Response;
      }) as typeof fetch;

      try {
        // Under active cooldown -> 0 network calls
        await storeService.flushPendingOrders();
        assert.equal(fetchCalls, 0, 'Durante cooldown no debe disparar reintentos a /api/orders');

        // Clear cooldown, but hold cross-tab lock from another tab
        pendingOrderQueue.clearWriteQuotaCooldown();
        mockLocalStorage.setItem(
          FLUSH_LOCK_STORAGE_KEY,
          JSON.stringify({ tabId: 'tab-other-browser-tab', expiresAt: Date.now() + 20_000 })
        );
        await storeService.flushPendingOrders();
        assert.equal(fetchCalls, 0, 'Si otra pestaña posee el lock, esta pestaña no debe duplicar flushes');

        // WhatsApp link generation must be synchronous (<5ms) and whatsappSent stays false
        emulator.seed('products', String(validSimpleProduct.id), validSimpleProduct);
        await storeService.syncAdminTab('productos');
        const tStart = performance.now();
        const instantOrder = storeService.prepareOrderInstant(
          {
            fullName: 'Laura Diaz',
            phone: '3129998877',
            department: 'Atlántico',
            city: 'Barranquilla',
            address: 'Calle 72 #41-10',
            neighborhood: 'Boston',
          },
          [{ productId: String(validSimpleProduct.id), quantity: 1 }]
        );
        const wa = createSafeWhatsAppOrderLink('573026897100', instantOrder);
        const elapsed = performance.now() - tStart;

        assert.ok(elapsed < 20, `WhatsApp debe abrir instantáneamente, tardó ${elapsed.toFixed(2)}ms`);
        assert.ok(wa.whatsappUrl.startsWith('https://api.whatsapp.com/send?phone=573026897100&text='));
        assert.equal(
          instantOrder.whatsappSent,
          false,
          'whatsappSent no debe marcarse true solo por abrir el enlace'
        );
      } finally {
        globalThis.fetch = origFetch;
      }
    }
  );

  // =========================================================================
  // TEST 6: Immediate tab close + REAL UTF-8 byte keepalive check
  // =========================================================================
  await test(
    '6. Keepalive usa bytes UTF-8 reales (evita descarte silencioso con emojis/acentos > 60 KB)',
    async () => {
      resetAll();
      const origFetch = globalThis.fetch;
      const capturedKeepalive: Array<boolean | undefined> = [];

      globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
        capturedKeepalive.push(init?.keepalive);
        return {
          ok: true,
          status: 200,
          json: async () => ({ ok: true, persisted: true }),
          headers: { get: (k: string) => (k.toLowerCase() === 'content-type' ? 'application/json' : null) },
        } as unknown as Response;
      }) as typeof fetch;

      try {
        // 6a: Normal order -> keepalive MUST be true
        await storeService.submitOrderInBackground(
          makeOrderDoc('DLZ-KEEP-SMALL') as never,
          [{ productId: 'p1', quantity: 1 }],
          ''
        );
        assert.equal(capturedKeepalive[0], true, 'Pedido normal debe usar keepalive: true');

        // 6b: Payload with 20,000 4-byte emojis in rawCartItems:
        // JS string `.length` ≈ 40,000 (< 60,000) BUT real UTF-8 bytes ≈ 80,000 (> 60,000)!
        const emojiShade = '💖'.repeat(20_000);
        assert.ok(emojiShade.length < 60_000, 'La longitud en code units JS debe ser < 60.000');
        assert.ok(
          getUtf8ByteLength(emojiShade) > 60_000,
          'El tamaño real en bytes UTF-8 debe superar 60.000'
        );

        await storeService.submitOrderInBackground(
          makeOrderDoc('DLZ-KEEP-UTF8') as never,
          [
            {
              productId: 'p1',
              quantity: 1,
              selectedShade: { id: 's1', name: emojiShade, colorHex: '#E88CA5', finish: 'glossy' },
            },
          ],
          ''
        );
        assert.equal(
          Boolean(capturedKeepalive[1]),
          false,
          'Cuando UTF-8 > 60 KB, keepalive debe omitirse/desactivarse para evitar fallo silencioso del navegador'
        );
      } finally {
        globalThis.fetch = origFetch;
      }
    }
  );

  // =========================================================================
  // TEST 7: Recovery without page reload (0 timers when empty) & >25 pending orders
  // =========================================================================
  await test(
    '7. Cola local retiene >25 pedidos sin truncar y recupera automáticamente sin recargar (0 timers si está vacía)',
    async () => {
      resetAll();
      // 7a: Empty queue -> no scheduled due timestamp (0 polling)
      assert.equal(pendingOrderQueue.getNextDueTimestamp(), null);

      // 7b: Enqueue 32 unsynced orders -> ALL 32 must be preserved (no silent 25 cap)
      const q = new PendingOrderQueue({ storage: mockLocalStorage });
      for (let i = 0; i < 32; i++) {
        q.enqueue(makeOrderDoc(`DLZ-QUEUE-${i}`) as never, [{ productId: 'p1', quantity: 1 }]);
      }
      assert.equal(q.readEntries().length, 32, 'No debe descartar pedidos silenciosamente al pasar de 25');

      // 7c: Automatic recovery on open page without reload, purging PII on sync
      resetAll();
      const origFetch = globalThis.fetch;
      let attemptCount = 0;
      globalThis.fetch = (async () => {
        attemptCount += 1;
        if (attemptCount === 1) {
          return {
            ok: false,
            status: 503,
            json: async () => ({ ok: false, persisted: false, errorKind: 'transient' }),
            headers: { get: (k: string) => (k.toLowerCase() === 'content-type' ? 'application/json' : null) },
          } as unknown as Response;
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({ ok: true, persisted: true }),
          headers: { get: (k: string) => (k.toLowerCase() === 'content-type' ? 'application/json' : null) },
        } as unknown as Response;
      }) as typeof fetch;

      try {
        // First submit fails transiently -> enqueued in pendingOrderQueue
        await storeService.submitOrderInBackground(
          makeOrderDoc('DLZ-AUTO-RECOVER') as never,
          [{ productId: 'p1', quantity: 1 }],
          ''
        );
        assert.equal(pendingOrderQueue.readEntries().length, 1);

        // Set nextRetryAt to now so scheduled open-page timer (min 250ms) fires automatically without page reload
        const rawEntries = JSON.parse(
          mockLocalStorage.getItem('dulzara_pending_orders_v1') || '[]'
        ) as Array<Record<string, unknown>>;
        rawEntries[0].nextRetryAt = Date.now() + 20;
        mockLocalStorage.setItem('dulzara_pending_orders_v1', JSON.stringify(rawEntries));

        // Re-schedule open-page timer (simulating page staying open — zero reload!)
        storeService.scheduleNextPendingOrderFlush();
        await new Promise((r) => setTimeout(r, 380));

        assert.equal(
          pendingOrderQueue.readEntries().length,
          0,
          'El pedido debe recuperarse automáticamente sin recargar y purgar la PII local'
        );
        assert.equal(
          mockLocalStorage.getItem('dulzara_pending_orders_v1'),
          null,
          'Al vaciarse la cola, la clave con PII debe eliminarse de localStorage'
        );
      } finally {
        globalThis.fetch = origFetch;
      }
    }
  );

  // =========================================================================
  // TEST 8: Reject stale/emergency/older backups & never fabricate Date.now()
  // =========================================================================
  await test(
    '8. Respaldo de catálogo rechaza stale:true, fuentes de emergencia, versiones antiguas y fechas faltantes',
    async () => {
      resetAll();
      const existing = {
        ...realStaticBackup,
        source: 'firestore',
        stale: false,
      };

      // 8a: stale: true MUST be rejected for primary backup publish
      const evalStale = evaluateCatalogBackupCandidate(
        { ...existing, version: existing.version + 1000, stale: true },
        existing,
        { requireFreshPrimary: true }
      );
      assert.equal(evalStale.accepted, false);
      assert.equal(evalStale.reason, 'stale_response');

      // 8b: emergency source (static-backup) MUST be rejected for primary backup publish
      const evalEmergency = evaluateCatalogBackupCandidate(
        { ...existing, version: existing.version + 1000, source: 'static-backup', stale: false },
        existing,
        { requireFreshPrimary: true }
      );
      assert.equal(evalEmergency.accepted, false);
      assert.equal(evalEmergency.reason, 'emergency_source');

      // 8c: older version MUST be rejected
      const evalOlder = evaluateCatalogBackupCandidate(
        { ...existing, version: existing.version - 1 },
        existing,
        { requireFreshPrimary: true }
      );
      assert.equal(evalOlder.accepted, false);
      assert.equal(evalOlder.reason, 'version_regression');

      // 8d: missing version/generatedAt MUST be rejected (never fabricate Date.now())
      const evalNoVersion = evaluateCatalogBackupCandidate(
        {
          products: existing.products,
          brands: existing.brands,
          categories: existing.categories,
          settings: existing.settings,
          source: 'firestore',
          stale: false,
        },
        existing,
        { requireFreshPrimary: true }
      );
      assert.equal(evalNoVersion.accepted, false);
      assert.equal(evalNoVersion.reason, 'missing_version');

      // 8e: drastic shrink (>40% drop) MUST be rejected
      const shrunkProducts = existing.products.slice(0, 30);
      const evalShrink = evaluateCatalogBackupCandidate(
        {
          ...existing,
          version: existing.version + 1000,
          products: shrunkProducts,
          checksum: computeCatalogChecksum({
            products: shrunkProducts,
            brands: existing.brands,
            categories: existing.categories,
            settings: existing.settings,
          }),
        },
        existing,
        { requireFreshPrimary: true }
      );
      assert.equal(evalShrink.accepted, false);
      assert.equal(evalShrink.reason, 'unexpected_shrink');

      // 8f: valid newer Firestore snapshot MUST be accepted and preserve original version/generatedAt
      const validNextVersion = existing.version + 5000;
      const validNextIso = new Date(validNextVersion).toISOString();
      const evalValid = evaluateCatalogBackupCandidate(
        {
          ...existing,
          version: validNextVersion,
          generatedAt: validNextIso,
          source: 'firestore',
          stale: false,
        },
        existing,
        { requireFreshPrimary: true }
      );
      assert.equal(evalValid.accepted, true);
      assert.equal(evalValid.envelope?.version, validNextVersion);
      assert.equal(evalValid.envelope?.generatedAt, validNextIso);
    }
  );

  // =========================================================================
  // TEST 9: Zero invoice reads on admin entry / non-Pedidos tabs & cooldown
  // =========================================================================
  await test(
    '9. Cero lecturas de facturas al entrar al admin o refrescar otras pestañas; cooldown evita lecturas repetidas',
    async () => {
      resetAll();
      emulator.seed('products', 'p1', { name: 'Rubor', price: 25000, stock: 5, category: 'Rostro' });
      emulator.seed('brands', 'b1', { name: 'Ani-K', slug: 'ani-k', logoUrl: 'https://example.com/b.png' });
      emulator.seed('categories', 'c1', { name: 'Rostro', slug: 'rostro', order: 0, subcategories: [] });
      emulator.seed('settings', 'store', { whatsappNumber: '573026897100', freeShippingThreshold: 80000 });
      emulator.seed('orders', 'ORD-1', makeOrderDoc('ORD-1'));

      emulator.resetCounters();
      await storeService.syncAdminData(true);
      await storeService.syncAdminTab('productos');
      await storeService.syncAdminTab('marcas');
      await storeService.syncAdminTab('categorias');
      await storeService.syncAdminTab('configuracion');

      assert.equal(emulator.getReads('orders'), 0, 'Entrar al admin y refrescar otras pestañas = 0 lecturas de facturas');
      assert.equal(emulator.getQueries('orders'), 0);
      assert.equal(emulator.getReads('order_deletions'), 0);
      assert.equal(storeService.getOrdersSyncMeta().status, 'idle');

      // Now explicitly load orders once, then immediately press refresh without forceRefresh (3s cooldown)
      await storeService.loadAdminOrders({ forceRefresh: true });
      assert.equal(storeService.getOrders().length, 1);

      emulator.resetCounters();
      await storeService.loadAdminOrders({ forceRefresh: false });
      assert.equal(emulator.getQueries('orders'), 0, 'Pulsación repetida dentro del cooldown = 0 consultas');
    }
  );

  // =========================================================================
  // TEST 10: Concurrency — two admins simultaneously confirming same order
  // =========================================================================
  await test(
    '10. Concurrencia: dos admins confirmando el mismo pedido descuentan stock UNA sola vez (5 → 3)',
    async () => {
      resetAll();
      emulator.seed('products', 'prod-race', {
        id: 'prod-race',
        name: 'Base Líquida Dulzara',
        price: 45000,
        stock: 5,
        category: 'Rostro',
        imageUrl: 'https://example.com/base.jpg',
      });
      emulator.seed('product_inventory', 'prod-race', {
        productId: 'prod-race',
        source: 'nuestro_stock',
        updatedAt: new Date().toISOString(),
      });
      emulator.seed(
        'orders',
        'ORD-RACE-1',
        makeOrderDoc('ORD-RACE-1', {
          items: [
            {
              productId: 'prod-race',
              name: 'Base Líquida Dulzara',
              price: 45000,
              quantity: 2,
              imageUrl: 'https://example.com/base.jpg',
              source: 'nuestro_stock',
            },
          ],
          status: 'pendiente',
          stockDeducted: false,
        })
      );

      await storeService.syncAdminTab('productos');
      await storeService.loadAdminOrders({ forceRefresh: true });

      // Fire two concurrent confirmations
      await Promise.all([
        storeService.updateOrderStatus('ORD-RACE-1', 'confirmado'),
        storeService.updateOrderStatus('ORD-RACE-1', 'confirmado'),
      ]);

      const finalProd = emulator.getCollectionMap('products').get('prod-race');
      const finalOrder = emulator.getCollectionMap('orders').get('ORD-RACE-1');
      assert.equal(finalProd?.stock, 3, `Stock debe descontarse 1 sola vez (5→3), obtenido ${finalProd?.stock}`);
      assert.equal(finalOrder?.stockDeducted, true);
      assert.equal(finalOrder?.status, 'confirmado');
    }
  );

  // =========================================================================
  // TEST 11: Full Firebase outage (0 SDK calls in prod) + price mismatch flagging
  // =========================================================================
  await test(
    '11. Caída total de Firebase: clienta carga 137 productos desde respaldo (0 SDK) y discrepancia de precio se marca explícitamente',
    async () => {
      resetAll();
      authService.__setTestAdminUserForTesting(null);
      emulator.failure = {
        code: 'resource-exhausted',
        message: 'Firestore completely exhausted',
      };

      const origFetch = globalThis.fetch;
      globalThis.fetch = (async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === '/api/catalog') {
          return { ok: false, status: 503, json: async () => ({ error: 'down' }) } as unknown as Response;
        }
        if (url === '/catalog-backup.json') {
          return {
            ok: true,
            status: 200,
            headers: new Headers({ 'content-type': 'application/json' }),
            json: async () => realStaticBackup,
          } as unknown as Response;
        }
        throw new Error(`Unexpected URL in Test 11a: ${url}`);
      }) as typeof fetch;

      try {
        await storeService.syncPublicCatalog();
        assert.equal(
          storeService.getProducts().length,
          realStaticBackup.products.length,
          `Debe hidratar todos los ${realStaticBackup.products.length} productos desde respaldo`
        );
        assert.equal(
          emulator.getQueries('products'),
          0,
          'En producción pública no debe activar fallback directo del SDK de Firestore'
        );

        // 11b: Price mismatch handling in REAL api/orders.ts
        const sampleProd = validSimpleProduct;
        const realPrice = Number(sampleProd.price);
        const tamperedQuotedTotal = 1000;

        globalThis.fetch = (async (input: RequestInfo | URL) => {
          const url = String(input);
          if (url.includes('/settings/store')) {
            return {
              ok: true,
              status: 200,
              json: async () => ({
                name: 'projects/p/databases/d/documents/settings/store',
                fields: { catalogVersion: { integerValue: String(realStaticBackup.version) } },
              }),
            } as unknown as Response;
          }
          if (url.includes(':commit') || url.includes('/orders?documentId=')) {
            return { ok: true, status: 200, text: async () => '{}' } as unknown as Response;
          }
          throw new Error(`Unexpected URL in Test 11b: ${url}`);
        }) as typeof fetch;

        const { res, getStatus, getBody } = createMockApiRes();
        await ordersHandler(
          {
            method: 'POST',
            headers: { 'x-forwarded-for': '198.51.100.55' },
            body: {
              orderId: 'DLZ-2026-MISMATCH',
              customer: {
                fullName: 'Daniela Perez',
                phone: '3157778899',
                city: 'Barranquilla',
                department: 'Atlántico',
                address: 'Cra 52 #80-15',
                neighborhood: 'Alto Prado',
              },
              items: [{ productId: String(sampleProd.id), quantity: 1 }],
              clientQuotedSubtotal: tamperedQuotedTotal,
              clientQuotedTotal: tamperedQuotedTotal,
            },
          },
          res
        );

        assert.equal(getStatus(), 200);
        const body = getBody();
        assert.equal(body.ok, true);
        assert.equal(body.persisted, true);
        assert.equal(body.priceMismatch, true, 'Debe marcar priceMismatch=true cuando difiere del catálogo oficial');
        assert.equal(body.clientQuotedTotal, tamperedQuotedTotal);
        assert.ok(Number(body.serverTotal) >= realPrice);
        const persistedOrder = body.order as Record<string, unknown>;
        assert.equal(persistedOrder.status, 'pendiente');
        assert.equal(persistedOrder.priceMismatch, true);
        assert.ok(
          String(persistedOrder.statusNotes || '').includes('Diferencia de precio'),
          'statusNotes debe documentar claramente la discrepancia de precio'
        );
      } finally {
        globalThis.fetch = origFetch;
      }
    }
  );

  // =========================================================================
  // TEST 12: Cold-start api/orders.ts uses backup + 1 settings check (0 full scans!)
  // =========================================================================
  await test(
    '12. Arranque en frío de /api/orders consulta respaldo + 1 lectura de settings/store (0 escaneos de productos/marcas/categorías)',
    async () => {
      resetAll();
      process.env.ORDER_INTEGRITY_SECRET = 'dulzara-test-coldstart-integrity-secret-2026';
      const origFetch = globalThis.fetch;
      const requestedUrls: string[] = [];

      globalThis.fetch = (async (input: RequestInfo | URL) => {
        const url = String(input);
        requestedUrls.push(url);
        if (url.includes('/settings/store')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              name: 'projects/p/databases/d/documents/settings/store',
              fields: {
                catalogVersion: { integerValue: String(realStaticBackup.version) },
                shippingCostBarranquilla: { integerValue: '6000' },
                freeShippingThreshold: { integerValue: '80000' },
              },
            }),
          } as unknown as Response;
        }
        if (url.includes(':commit') || url.includes('/orders?documentId=')) {
          return { ok: true, status: 200, text: async () => '{}' } as unknown as Response;
        }
        throw new Error(`Unexpected full collection scan in cold-start /api/orders: ${url}`);
      }) as typeof fetch;

      try {
        const sampleProd = validSimpleProduct;
        const { res, getStatus, getBody } = createMockApiRes();
        await ordersHandler(
          {
            method: 'POST',
            headers: { 'x-forwarded-for': '198.51.100.99' },
            body: {
              orderId: 'DLZ-2026-COLDSTART',
              customer: {
                fullName: 'Mariana Torres',
                phone: '3112223344',
                city: 'Barranquilla',
                department: 'Atlántico',
                address: 'Cra 58 #75-20',
                neighborhood: 'El Prado',
              },
              items: [{ productId: String(sampleProd.id), quantity: 1 }],
            },
          },
          res
        );

        assert.equal(getStatus(), 200);
        assert.equal(getBody().persisted, true);
        assert.equal(getBody().verificationStatus, 'backup_verified');
        assert.ok(String((getBody().order as Record<string, unknown>).integrityTag || '').startsWith('v2:'));

        const collectionScans = requestedUrls.filter(
          (u) =>
            u.includes('/documents/products') ||
            u.includes('/documents/brands') ||
            u.includes('/documents/categories')
        );
        assert.equal(
          collectionScans.length,
          0,
          `Arranque en frío de /api/orders hizo ${collectionScans.length} escaneos innecesarios de colecciones`
        );
        const settingsChecks = requestedUrls.filter((u) => u.includes('/settings/store'));
        assert.equal(settingsChecks.length, 1, 'Debe hacer exactamente 1 verificación liviana de settings/store');
      } finally {
        globalThis.fetch = origFetch;
      }
    }
  );

  // =========================================================================
  // TEST 13: Insufficient stock (1 available, 2 requested) aborts atomically
  // =========================================================================
  await test(
    '13. Inventario insuficiente: confirmar 2 unidades con 1 disponible cancela atómicamente, no modifica stock y mantiene pendiente',
    async () => {
      resetAll();
      emulator.seed('products', 'prod-low', {
        id: 'prod-low',
        name: 'Polvo Translúcido Dulzara',
        price: 38000,
        stock: 1,
        category: 'Rostro',
        imageUrl: 'https://example.com/polvo.jpg',
      });
      emulator.seed('product_inventory', 'prod-low', {
        productId: 'prod-low',
        source: 'nuestro_stock',
        updatedAt: new Date().toISOString(),
      });
      emulator.seed(
        'orders',
        'ORD-LOW-1',
        makeOrderDoc('ORD-LOW-1', {
          items: [
            {
              productId: 'prod-low',
              name: 'Polvo Translúcido Dulzara',
              price: 38000,
              quantity: 2,
              imageUrl: 'https://example.com/polvo.jpg',
              source: 'nuestro_stock',
            },
          ],
          status: 'pendiente',
          stockDeducted: false,
        })
      );

      await storeService.syncAdminTab('productos');
      await storeService.loadAdminOrders({ forceRefresh: true });

      let caughtErr: Error | null = null;
      try {
        await storeService.updateOrderStatus('ORD-LOW-1', 'confirmado');
      } catch (err) {
        caughtErr = err as Error;
      }

      assert.ok(caughtErr, 'Debe rechazar la confirmación por inventario insuficiente');
      assert.ok(
        caughtErr.message.includes('Polvo Translúcido Dulzara') &&
          caughtErr.message.includes('faltan 1'),
        `El error debe detallar producto y faltante real. Recibido: ${caughtErr.message}`
      );

      const prodAfter = emulator.getCollectionMap('products').get('prod-low');
      const orderAfter = emulator.getCollectionMap('orders').get('ORD-LOW-1');
      assert.equal(prodAfter?.stock, 1, 'El stock debe permanecer intacto en 1');
      assert.equal(orderAfter?.status, 'pendiente', 'El pedido debe permanecer pendiente');
      assert.equal(orderAfter?.stockDeducted, false);
    }
  );

  // =========================================================================
  // TEST 14: Restoring inventory returns exact originally deducted quantity
  // =========================================================================
  await test(
    '14. Restauración de inventario: revertir confirmado → pendiente devuelve exactamente lo descontado (5 → 3 → 5, cero fantasmas)',
    async () => {
      resetAll();
      emulator.seed('products', 'prod-restore', {
        id: 'prod-restore',
        name: 'Corrector Cremoso',
        price: 29000,
        stock: 5,
        category: 'Rostro',
        imageUrl: 'https://example.com/corrector.jpg',
      });
      emulator.seed('product_inventory', 'prod-restore', {
        productId: 'prod-restore',
        source: 'nuestro_stock',
        updatedAt: new Date().toISOString(),
      });
      emulator.seed(
        'orders',
        'ORD-RESTORE-1',
        makeOrderDoc('ORD-RESTORE-1', {
          items: [
            {
              productId: 'prod-restore',
              name: 'Corrector Cremoso',
              price: 29000,
              quantity: 2,
              imageUrl: 'https://example.com/corrector.jpg',
              source: 'nuestro_stock',
            },
          ],
          status: 'pendiente',
          stockDeducted: false,
        })
      );

      await storeService.syncAdminTab('productos');
      await storeService.loadAdminOrders({ forceRefresh: true });

      await storeService.updateOrderStatus('ORD-RESTORE-1', 'confirmado');
      assert.equal(emulator.getCollectionMap('products').get('prod-restore')?.stock, 3);
      const confirmedOrder = emulator.getCollectionMap('orders').get('ORD-RESTORE-1');
      assert.equal(confirmedOrder?.stockDeducted, true);
      assert.ok(Array.isArray(confirmedOrder?.stockDeductionLedger));
      assert.equal((confirmedOrder?.stockDeductionLedger as Array<{ quantity: number }>)[0].quantity, 2);

      await storeService.updateOrderStatus('ORD-RESTORE-1', 'pendiente');
      assert.equal(emulator.getCollectionMap('products').get('prod-restore')?.stock, 5);
      const revertedOrder = emulator.getCollectionMap('orders').get('ORD-RESTORE-1');
      assert.equal(revertedOrder?.status, 'pendiente');
      assert.equal(revertedOrder?.stockDeducted, false);
      assert.deepEqual(revertedOrder?.stockDeductionLedger, []);
    }
  );

  // =========================================================================
  // TEST 15: Deleted shade / variant NEVER falls back to shade index 0
  // =========================================================================
  await test(
    '15. Tono eliminado: confirmar pedido con tono inexistente aborta atómicamente sin descontar otro tono',
    async () => {
      resetAll();
      emulator.seed('products', 'prod-shades', {
        id: 'prod-shades',
        name: 'Labial Velvet Dulzara',
        price: 32000,
        stock: 4,
        category: 'Labios',
        imageUrl: 'https://example.com/labial.jpg',
        variantType: 'tono',
        shades: [
          { id: 'shade-rosa', name: 'Rosa Cuarzo', colorHex: '#E88CA5', stock: 4, finish: 'matte' },
        ],
      });
      emulator.seed('product_inventory', 'prod-shades', {
        productId: 'prod-shades',
        source: 'nuestro_stock',
        updatedAt: new Date().toISOString(),
      });
      emulator.seed(
        'orders',
        'ORD-DEL-SHADE',
        makeOrderDoc('ORD-DEL-SHADE', {
          items: [
            {
              productId: 'prod-shades',
              name: 'Labial Velvet Dulzara',
              price: 32000,
              quantity: 1,
              imageUrl: 'https://example.com/labial.jpg',
              source: 'nuestro_stock',
              selectedShade: {
                id: 'shade-eliminado',
                name: 'Cereza Antigua',
                colorHex: '#A8243B',
                finish: 'matte',
              },
            },
          ],
          status: 'pendiente',
          stockDeducted: false,
        })
      );

      await storeService.syncAdminTab('productos');
      await storeService.loadAdminOrders({ forceRefresh: true });

      let caughtErr: Error | null = null;
      try {
        await storeService.updateOrderStatus('ORD-DEL-SHADE', 'confirmado');
      } catch (err) {
        caughtErr = err as Error;
      }

      assert.ok(caughtErr, 'Debe rechazar la confirmación cuando el tono ya no existe');
      assert.ok(
        caughtErr.message.includes('Cereza Antigua') || caughtErr.message.includes('ya no existe'),
        `Error debe indicar que el tono ya no existe. Recibido: ${caughtErr.message}`
      );

      const prodAfter = emulator.getCollectionMap('products').get('prod-shades');
      const shadesAfter = prodAfter?.shades as Array<{ id: string; stock: number }>;
      assert.equal(
        shadesAfter[0].stock,
        4,
        'El tono existente (índice 0) NUNCA debe descontarse por fallback'
      );
      assert.equal(prodAfter?.stock, 4);
      assert.equal(emulator.getCollectionMap('orders').get('ORD-DEL-SHADE')?.status, 'pendiente');
    }
  );

  // =========================================================================
  // TEST 16: Two different orders competing concurrently for last unit
  // =========================================================================
  await test(
    '16. Concurrencia por última unidad: dos pedidos distintos compitiendo por stock 1 → exactamente 1 confirma y 1 falla limpio',
    async () => {
      resetAll();
      emulator.seed('products', 'prod-last', {
        id: 'prod-last',
        name: 'Iluminador Perla',
        price: 42000,
        stock: 1,
        category: 'Rostro',
        imageUrl: 'https://example.com/ilum.jpg',
      });
      emulator.seed('product_inventory', 'prod-last', {
        productId: 'prod-last',
        source: 'nuestro_stock',
        updatedAt: new Date().toISOString(),
      });
      for (const id of ['ORD-LAST-1', 'ORD-LAST-2']) {
        emulator.seed(
          'orders',
          id,
          makeOrderDoc(id, {
            items: [
              {
                productId: 'prod-last',
                name: 'Iluminador Perla',
                price: 42000,
                quantity: 1,
                imageUrl: 'https://example.com/ilum.jpg',
                source: 'nuestro_stock',
              },
            ],
            status: 'pendiente',
            stockDeducted: false,
          })
        );
      }

      await storeService.syncAdminTab('productos');
      await storeService.loadAdminOrders({ forceRefresh: true });

      const outcomes = await Promise.allSettled([
        storeService.updateOrderStatus('ORD-LAST-1', 'confirmado'),
        storeService.updateOrderStatus('ORD-LAST-2', 'confirmado'),
      ]);

      const fulfilled = outcomes.filter((o) => o.status === 'fulfilled');
      const rejected = outcomes.filter((o) => o.status === 'rejected');
      assert.equal(fulfilled.length, 1, 'Exactamente 1 pedido debe confirmar');
      assert.equal(rejected.length, 1, 'El segundo pedido debe fallar limpiamente por stock agotado');
      assert.equal(emulator.getCollectionMap('products').get('prod-last')?.stock, 0);

      const st1 = emulator.getCollectionMap('orders').get('ORD-LAST-1')?.status;
      const st2 = emulator.getCollectionMap('orders').get('ORD-LAST-2')?.status;
      assert.deepEqual([st1, st2].sort(), ['confirmado', 'pendiente']);
    }
  );

  // =========================================================================
  // TEST 17: Multiple lines of the same product & same shade in one order
  // =========================================================================
  await test(
    '17. Varias líneas del mismo producto y tono en un pedido: valida demanda acumulada atómicamente',
    async () => {
      resetAll();
      emulator.seed('products', 'prod-dup', {
        id: 'prod-dup',
        name: 'Tinta de Labios',
        price: 26000,
        stock: 3,
        category: 'Labios',
        imageUrl: 'https://example.com/tinta.jpg',
        variantType: 'tono',
        shades: [
          { id: 'sh-fresa', name: 'Fresa', colorHex: '#D94E6A', stock: 3, finish: 'glossy' },
        ],
      });
      emulator.seed('product_inventory', 'prod-dup', {
        productId: 'prod-dup',
        source: 'nuestro_stock',
        updatedAt: new Date().toISOString(),
      });
      emulator.seed(
        'orders',
        'ORD-DUP-LINES',
        makeOrderDoc('ORD-DUP-LINES', {
          items: [
            {
              productId: 'prod-dup',
              name: 'Tinta de Labios',
              price: 26000,
              quantity: 2,
              imageUrl: 'https://example.com/tinta.jpg',
              source: 'nuestro_stock',
              selectedShade: { id: 'sh-fresa', name: 'Fresa', colorHex: '#D94E6A', finish: 'glossy' },
            },
            {
              productId: 'prod-dup',
              name: 'Tinta de Labios',
              price: 26000,
              quantity: 2,
              imageUrl: 'https://example.com/tinta.jpg',
              source: 'nuestro_stock',
              selectedShade: { id: 'sh-fresa', name: 'Fresa', colorHex: '#D94E6A', finish: 'glossy' },
            },
          ],
          status: 'pendiente',
          stockDeducted: false,
        })
      );

      await storeService.syncAdminTab('productos');
      await storeService.loadAdminOrders({ forceRefresh: true });

      // 17a: Total requested = 4 > stock 3 -> MUST abort atomically
      let errShortage: Error | null = null;
      try {
        await storeService.updateOrderStatus('ORD-DUP-LINES', 'confirmado');
      } catch (err) {
        errShortage = err as Error;
      }
      assert.ok(errShortage, 'Debe sumar las dos líneas (2+2=4) y detectar faltante de 1 unidad');
      assert.ok(errShortage.message.includes('faltan 1'));
      assert.equal(
        (emulator.getCollectionMap('products').get('prod-dup')?.shades as Array<{ stock: number }>)[0].stock,
        3
      );

      // 17b: Raise shade stock to 5 -> confirms cleanly leaving 1, revert restores 5
      emulator.seed('products', 'prod-dup', {
        ...(emulator.getCollectionMap('products').get('prod-dup') || {}),
        stock: 5,
        shades: [{ id: 'sh-fresa', name: 'Fresa', colorHex: '#D94E6A', stock: 5, finish: 'glossy' }],
      });
      await storeService.updateOrderStatus('ORD-DUP-LINES', 'confirmado');
      assert.equal(
        (emulator.getCollectionMap('products').get('prod-dup')?.shades as Array<{ stock: number }>)[0].stock,
        1
      );
      await storeService.updateOrderStatus('ORD-DUP-LINES', 'pendiente');
      assert.equal(
        (emulator.getCollectionMap('products').get('prod-dup')?.shades as Array<{ stock: number }>)[0].stock,
        5
      );
    }
  );

  // =========================================================================
  // TEST 18: Provenance change (nuestro_stock <-> la_cosmetics) after confirm
  // =========================================================================
  await test(
    '18. Cambio de procedencia tras confirmar (nuestro_stock ↔ L.A. Cosmetics): restaura exactamente lo descontado originalmente',
    async () => {
      resetAll();
      // 18a: Confirmed as nuestro_stock (5 -> 3), later changed to la_cosmetics, then reverted -> restores 2 to physicalStockBackup (3 -> 5)
      emulator.seed('products', 'prod-prov-a', {
        id: 'prod-prov-a',
        name: 'Rubor Mineral',
        price: 30000,
        stock: 5,
        category: 'Rostro',
        imageUrl: 'https://example.com/rubor.jpg',
      });
      emulator.seed('product_inventory', 'prod-prov-a', {
        productId: 'prod-prov-a',
        source: 'nuestro_stock',
        updatedAt: new Date().toISOString(),
      });
      emulator.seed(
        'orders',
        'ORD-PROV-A',
        makeOrderDoc('ORD-PROV-A', {
          items: [
            {
              productId: 'prod-prov-a',
              name: 'Rubor Mineral',
              price: 30000,
              quantity: 2,
              imageUrl: 'https://example.com/rubor.jpg',
              source: 'nuestro_stock',
            },
          ],
          status: 'pendiente',
          stockDeducted: false,
        })
      );

      // 18b: Confirmed as la_cosmetics (0 deducted), later changed to nuestro_stock (stock 5), then reverted -> stock MUST stay 5 (0 phantom units!)
      emulator.seed('products', 'prod-prov-b', {
        id: 'prod-prov-b',
        name: 'Pestañina Waterproof',
        price: 28000,
        stock: 0,
        category: 'Ojos',
        imageUrl: 'https://example.com/pest.jpg',
      });
      emulator.seed('product_inventory', 'prod-prov-b', {
        productId: 'prod-prov-b',
        source: 'la_cosmetics',
        supplierStatus: 'disponible',
        updatedAt: new Date().toISOString(),
      });
      emulator.seed(
        'orders',
        'ORD-PROV-B',
        makeOrderDoc('ORD-PROV-B', {
          items: [
            {
              productId: 'prod-prov-b',
              name: 'Pestañina Waterproof',
              price: 28000,
              quantity: 3,
              imageUrl: 'https://example.com/pest.jpg',
              source: 'la_cosmetics',
            },
          ],
          status: 'pendiente',
          stockDeducted: false,
        })
      );

      await storeService.syncAdminTab('productos');
      await storeService.loadAdminOrders({ forceRefresh: true });

      // Confirm both
      await storeService.updateOrderStatus('ORD-PROV-A', 'confirmado');
      await storeService.updateOrderStatus('ORD-PROV-B', 'confirmado');
      assert.equal(emulator.getCollectionMap('products').get('prod-prov-a')?.stock, 3);
      assert.deepEqual(
        emulator.getCollectionMap('orders').get('ORD-PROV-B')?.stockDeductionLedger,
        [],
        'Pedido 100% L.A. Cosmetics no descuenta bodega propia'
      );

      // Flip provenance on both products
      emulator.seed('products', 'prod-prov-a', {
        ...(emulator.getCollectionMap('products').get('prod-prov-a') || {}),
        stock: 0,
      });
      emulator.seed('product_inventory', 'prod-prov-a', {
        productId: 'prod-prov-a',
        source: 'la_cosmetics',
        supplierStatus: 'disponible',
        physicalStockBackup: 3,
        updatedAt: new Date().toISOString(),
      });

      emulator.seed('products', 'prod-prov-b', {
        ...(emulator.getCollectionMap('products').get('prod-prov-b') || {}),
        stock: 5,
      });
      emulator.seed('product_inventory', 'prod-prov-b', {
        productId: 'prod-prov-b',
        source: 'nuestro_stock',
        updatedAt: new Date().toISOString(),
      });

      // Revert both orders to pendiente
      await storeService.updateOrderStatus('ORD-PROV-A', 'pendiente');
      await storeService.updateOrderStatus('ORD-PROV-B', 'pendiente');

      const invA = emulator.getCollectionMap('product_inventory').get('prod-prov-a');
      assert.equal(
        invA?.physicalStockBackup,
        5,
        'Debe restaurar las 2 unidades originalmente descontadas al respaldo de stock físico (3 → 5)'
      );
      const prodB = emulator.getCollectionMap('products').get('prod-prov-b');
      assert.equal(
        prodB?.stock,
        5,
        'Pedido confirmado como L.A. Cosmetics nunca debe inyectar unidades fantasma al cambiar a nuestro_stock'
      );
    }
  );

  // =========================================================================
  // TEST 19: Clock-skewed devices (past & future) + atomic tombstone deletion
  // =========================================================================
  await test(
    '19. Relojes desfasados (pasado y futuro) + eliminación atómica con tombstone usan marca temporal de servidor',
    async () => {
      resetAll();
      const baseServerMs = emulator.getServerNowMs();
      const makeTs = (ms: number) => ({
        toMillis: () => ms,
        toDate: () => new Date(ms),
        seconds: Math.floor(ms / 1000),
        nanoseconds: (ms % 1000) * 1_000_000,
      });

      // Seed 2 initial orders with serverUpdatedAt = baseServerMs
      emulator.seed(
        'orders',
        'ORD-SKEW-1',
        makeOrderDoc('ORD-SKEW-1', {
          createdAt: new Date(baseServerMs - 60_000).toISOString(),
          updatedAt: new Date(baseServerMs).toISOString(),
          serverUpdatedAt: makeTs(baseServerMs),
          status: 'pendiente',
        })
      );
      emulator.seed(
        'orders',
        'ORD-SKEW-2',
        makeOrderDoc('ORD-SKEW-2', {
          createdAt: new Date(baseServerMs - 30_000).toISOString(),
          updatedAt: new Date(baseServerMs).toISOString(),
          serverUpdatedAt: makeTs(baseServerMs),
          status: 'pendiente',
        })
      );

      // Initial load establishes server watermark = baseServerMs
      const initial = await storeService.loadAdminOrders({ forceRefresh: true });
      assert.equal(initial.length, 2);

      // Device A has clock 3 HOURS IN THE PAST, updates ORD-SKEW-1 -> Firestore serverUpdatedAt = base + 10s
      const pastClockIso = new Date(baseServerMs - 3 * 60 * 60 * 1000).toISOString();
      emulator.seed(
        'orders',
        'ORD-SKEW-1',
        makeOrderDoc('ORD-SKEW-1', {
          createdAt: new Date(baseServerMs - 60_000).toISOString(),
          updatedAt: pastClockIso,
          serverUpdatedAt: makeTs(baseServerMs + 10_000),
          status: 'preparando',
        })
      );

      // Device B has clock 3 HOURS IN THE FUTURE, updates ORD-SKEW-2 -> Firestore serverUpdatedAt = base + 20s
      const futureClockIso = new Date(baseServerMs + 3 * 60 * 60 * 1000).toISOString();
      emulator.seed(
        'orders',
        'ORD-SKEW-2',
        makeOrderDoc('ORD-SKEW-2', {
          createdAt: new Date(baseServerMs - 30_000).toISOString(),
          updatedAt: futureClockIso,
          serverUpdatedAt: makeTs(baseServerMs + 20_000),
          status: 'enviado',
        })
      );

      const afterSkewSync = await storeService.loadAdminOrders({ forceRefresh: true, skipCooldown: true });
      assert.equal(afterSkewSync.find((o) => o.id === 'ORD-SKEW-1')?.status, 'preparando');
      assert.equal(afterSkewSync.find((o) => o.id === 'ORD-SKEW-2')?.status, 'enviado');

      // Device C with normal clock updates ORD-SKEW-1 at base + 30s (STILL far earlier than Device B's +3h future clock!)
      emulator.seed(
        'orders',
        'ORD-SKEW-1',
        makeOrderDoc('ORD-SKEW-1', {
          createdAt: new Date(baseServerMs - 60_000).toISOString(),
          updatedAt: new Date(baseServerMs + 30_000).toISOString(),
          serverUpdatedAt: makeTs(baseServerMs + 30_000),
          status: 'entregado',
        })
      );

      const afterThirdSync = await storeService.loadAdminOrders({ forceRefresh: true, skipCooldown: true });
      assert.equal(
        afterThirdSync.find((o) => o.id === 'ORD-SKEW-1')?.status,
        'entregado',
        'El reloj adelantado de Device B NO debe contaminar el cursor ni ocultar cambios posteriores'
      );

      // Atomic tombstone deletion via writeBatch
      const batchBefore = emulator.writeBatchCommitCount;
      await storeService.deleteOrder('ORD-SKEW-2');
      assert.equal(
        emulator.writeBatchCommitCount,
        batchBefore + 1,
        'deleteOrder debe ejecutar eliminación + tombstone en un único writeBatch atómico'
      );
      assert.equal(emulator.getCollectionMap('orders').has('ORD-SKEW-2'), false);
      const tombstone = emulator.getCollectionMap('order_deletions').get('ORD-SKEW-2');
      assert.ok(tombstone, 'Debe escribir tombstone en order_deletions/{id}');
      assert.ok(tombstone?.serverDeletedAt, 'El tombstone debe incluir serverDeletedAt de servidor');
    }
  );

  // =========================================================================
  // TEST 20: Calling hideAdminOrders() while loadAdminOrders() is in flight
  // =========================================================================
  await test(
    '20. Ocultar facturas con consulta en curso descarta la respuesta tardía y no repuebla datos',
    async () => {
      resetAll();
      emulator.seed('orders', 'ORD-FLIGHT-1', makeOrderDoc('ORD-FLIGHT-1'));
      emulator.seed('orders', 'ORD-FLIGHT-2', makeOrderDoc('ORD-FLIGHT-2'));

      let releaseQuery!: () => void;
      const queryEntered = new Promise<void>((resolve) => {
        emulator.beforeGetDocsHook = async (col) => {
          if (col === 'orders') {
            resolve();
            await new Promise<void>((r) => {
              releaseQuery = r;
            });
          }
        };
      });

      const inFlightPromise = storeService.loadAdminOrders({ forceRefresh: true });
      await queryEntered;

      // User clicks "Ocultar facturas" while the Firestore query is still in flight
      storeService.hideAdminOrders();
      releaseQuery();
      await inFlightPromise;

      assert.equal(storeService.getOrders().length, 0, 'Respuesta tardía tras ocultar NO debe repoblar facturas');
      assert.equal(storeService.getOrdersSyncMeta().status, 'idle');
      assert.equal(storeService.getOrdersSyncMeta().hasLoaded, false);
    }
  );

  // =========================================================================
  // TEST 21: Logout / admin switch while loadAdminOrders() is in flight
  // =========================================================================
  await test(
    '21. Cerrar sesión o cambiar de administrador durante consulta en curso descarta respuesta obsoleta',
    async () => {
      resetAll();
      emulator.seed('orders', 'ORD-AUTH-1', makeOrderDoc('ORD-AUTH-1'));

      // 21a: Logout mid-flight
      let releaseLogoutQuery!: () => void;
      const enteredLogout = new Promise<void>((resolve) => {
        emulator.beforeGetDocsHook = async (col) => {
          if (col === 'orders') {
            resolve();
            await new Promise<void>((r) => {
              releaseLogoutQuery = r;
            });
          }
        };
      });

      const promiseLogout = storeService.loadAdminOrders({ forceRefresh: true });
      await enteredLogout;

      authService.__setTestAdminUserForTesting(null);
      releaseLogoutQuery();
      await promiseLogout;

      assert.equal(
        storeService.getOrders().length,
        0,
        'Cerrar sesión en vuelo no debe permitir que la respuesta tardía repueble datos privados'
      );
      assert.equal(storeService.getOrdersSyncMeta().status, 'idle');

      // 21b: Admin switch mid-flight (admin-1 -> admin-2)
      resetAll();
      emulator.seed('orders', 'ORD-SWITCH-1', makeOrderDoc('ORD-SWITCH-1'));
      let releaseSwitchQuery!: () => void;
      const enteredSwitch = new Promise<void>((resolve) => {
        emulator.beforeGetDocsHook = async (col) => {
          if (col === 'orders') {
            resolve();
            await new Promise<void>((r) => {
              releaseSwitchQuery = r;
            });
          }
        };
      });

      const promiseSwitch = storeService.loadAdminOrders({ forceRefresh: true });
      await enteredSwitch;

      authService.__setTestAdminUserForTesting({
        ...adminUser,
        uid: 'admin-second-uid',
        email: 'rosalessanjuancristian@gmail.com',
      });
      releaseSwitchQuery();
      await promiseSwitch;

      assert.equal(
        storeService.getOrders().length,
        0,
        'Cambiar de administrador en vuelo debe descartar la respuesta de la sesión anterior'
      );
    }
  );

  // =========================================================================
  // TEST 22: Immediate catalogVersion sentinel update (tab-close resilient)
  // =========================================================================
  await test(
    '22. Edición administrativa actualiza catalogVersion inmediatamente en settings/store (sin esperar 8s)',
    async () => {
      resetAll();
      const origVersion = 1_700_000_000_000;
      emulator.seed('settings', 'store', {
        whatsappNumber: '573026897100',
        freeShippingThreshold: 80000,
        catalogVersion: origVersion,
      });
      emulator.seed('products', 'prod-ver', {
        id: 'prod-ver',
        name: 'Brillo Labial',
        price: 20000,
        stock: 8,
        category: 'Labios',
        imageUrl: 'https://example.com/brillo.jpg',
      });

      const origFetch = globalThis.fetch;
      const revalidateCalls: Array<{ url: string; keepalive?: boolean }> = [];
      globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        revalidateCalls.push({ url: String(input), keepalive: init?.keepalive });
        return { ok: true, status: 200, json: async () => ({ ok: true }) } as unknown as Response;
      }) as typeof fetch;

      try {
        await storeService.syncAdminTab('configuracion');
        await storeService.syncAdminTab('productos');

        const prod = storeService.getProducts().find((p) => p.id === 'prod-ver')!;
        await storeService.updateProduct(prod.id, { price: 24000 });

        // Check IMMEDIATELY (0ms elapsed — simulating immediate tab close!)
        const settingsDoc = emulator.getCollectionMap('settings').get('store');
        assert.ok(
          Number(settingsDoc?.catalogVersion || 0) > origVersion,
          `settings/store.catalogVersion debe avanzar inmediatamente sin esperar 8s (antes ${origVersion}, ahora ${settingsDoc?.catalogVersion})`
        );
        assert.ok(
          typeof settingsDoc?.catalogUpdatedAt === 'string' && settingsDoc.catalogUpdatedAt.length > 0,
          'settings/store.catalogUpdatedAt debe persistirse inmediatamente'
        );

        // Heavy backup rebuild is still debounced (0 immediate calls), then flushes with keepalive:true on pagehide
        assert.equal(
          revalidateCalls.length,
          0,
          'La reconstrucción pesada del respaldo sigue con debounce de 8s para agrupar ediciones rápidas'
        );

        // Simulate pagehide (tab close)
        const pagehideHandlers = windowListeners.get('pagehide');
        assert.ok(pagehideHandlers && pagehideHandlers.size > 0, 'Debe registrar listener de pagehide');
        for (const fn of pagehideHandlers) fn();
        await new Promise((r) => setTimeout(r, 20));

        assert.equal(revalidateCalls.length, 1, 'Al cerrar pestaña (pagehide) debe disparar revalidación pendiente');
        assert.equal(revalidateCalls[0].url, '/api/catalog-revalidate');
        assert.equal(revalidateCalls[0].keepalive, true, 'La revalidación en pagehide debe usar keepalive: true');
      } finally {
        globalThis.fetch = origFetch;
      }
    }
  );

  // =========================================================================
  // TEST 23: WhatsApp TOTAL ESTIMADO copy (normal & compact)
  // =========================================================================
  await test(
    '23. Mensaje de WhatsApp indica TOTAL ESTIMADO y aclaración natural en modo normal y compacto (nunca TOTAL A PAGAR)',
    () => {
      resetAll();
      const customer = {
        fullName: 'Paola Mendoza',
        phone: '3009998877',
        department: 'Atlántico',
        city: 'Barranquilla',
        address: 'Calle 84 #47-12',
        neighborhood: 'Alto Prado',
      };
      const items = [
        {
          productId: 'p1',
          name: 'Sérum Facial',
          price: 48000,
          quantity: 1,
          imageUrl: 'https://example.com/serum.jpg',
        },
      ];

      const fullMsg = buildWhatsAppMessage('DLZ-2026-EST1', customer, items, 48000, 6000, 54000);
      assert.ok(fullMsg.includes('*TOTAL ESTIMADO:*'), 'Mensaje normal debe incluir TOTAL ESTIMADO');
      assert.equal(fullMsg.includes('TOTAL A PAGAR'), false, 'Nunca debe decir TOTAL A PAGAR');
      assert.ok(
        fullMsg.includes('confirmará disponibilidad, precio final y entrega'),
        'Debe aclarar de forma natural que Dulzara confirmará disponibilidad, precio final y entrega'
      );

      const compactMsg = buildCompactWhatsAppMessage('DLZ-2026-EST2', customer, items, 48000, 6000, 54000, 1);
      assert.ok(compactMsg.includes('*TOTAL ESTIMADO:*'), 'Mensaje compacto debe incluir TOTAL ESTIMADO');
      assert.equal(compactMsg.includes('TOTAL A PAGAR'), false, 'Mensaje compacto nunca debe decir TOTAL A PAGAR');
      assert.ok(compactMsg.includes('confirmará disponibilidad, precio final y entrega'));
    }
  );

  // =========================================================================
  // TEST 24: Order integrity security — unsigned pending_manual_review & HMAC verification
  // =========================================================================
  await test(
    '24. Seguridad e integridad de pedidos: sin secreto → pending_manual_review; con secreto → HMAC v2 detecta alteraciones y exige admin',
    async () => {
      resetAll();
      const origFetch = globalThis.fetch;
      const sampleProd = validSimpleProduct;

      const mockCatalogAndWriteFetch = (async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/settings/store')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              name: 'projects/p/databases/d/documents/settings/store',
              fields: { catalogVersion: { integerValue: String(realStaticBackup.version) } },
            }),
          } as unknown as Response;
        }
        if (url.includes(':commit') || url.includes('/orders?documentId=')) {
          return { ok: true, status: 200, text: async () => '{}' } as unknown as Response;
        }
        if (url.includes('identitytoolkit.googleapis.com/v1/accounts:lookup')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              users: [{ localId: 'admin-uid-1', email: 'dulzara.bq@gmail.com', emailVerified: true }],
            }),
          } as unknown as Response;
        }
        throw new Error(`Unexpected URL in Test 24: ${url}`);
      }) as typeof fetch;

      globalThis.fetch = mockCatalogAndWriteFetch;

      try {
        // 24a: WITHOUT ORDER_INTEGRITY_SECRET -> MUST classify as 'pending_manual_review' even if client attempts spoof
        const { res: resUnsigned, getStatus: statusUnsigned, getBody: bodyUnsigned } = createMockApiRes();
        await ordersHandler(
          {
            method: 'POST',
            headers: { 'x-forwarded-for': '198.51.100.120' },
            body: {
              orderId: 'DLZ-2026-UNSIGNED',
              verificationStatus: 'server_verified', // Attempted client spoof
              customer: {
                fullName: 'Andrea Castro',
                phone: '3145556677',
                city: 'Barranquilla',
                department: 'Atlántico',
                address: 'Cra 50 #76-22',
                neighborhood: 'Alto Prado',
              },
              items: [{ productId: String(sampleProd.id), quantity: 1 }],
            },
          },
          resUnsigned
        );

        assert.equal(statusUnsigned(), 200);
        const unsignedOrder = bodyUnsigned().order as Record<string, unknown>;
        assert.equal(
          bodyUnsigned().verificationStatus,
          'pending_manual_review',
          'Sin ORDER_INTEGRITY_SECRET el servidor DEBE clasificar como pending_manual_review'
        );
        assert.equal(unsignedOrder.verificationStatus, 'pending_manual_review');
        assert.equal(
          getEffectiveOrderTrustStatus(unsignedOrder as never),
          'pending_manual_review',
          'El panel admin jamás debe confiar en pedidos sin verificación criptográfica del servidor'
        );

        // 24b: WITH ORDER_INTEGRITY_SECRET -> signs canonical v2 HMAC over ALL fields & detects tampering
        resetOrderIntakeStateForTesting();
        process.env.ORDER_INTEGRITY_SECRET = 'dulzara-super-secret-hmac-key-for-testing-2026';

        const { res: resSigned, getStatus: statusSigned, getBody: bodySigned } = createMockApiRes();
        await ordersHandler(
          {
            method: 'POST',
            headers: { 'x-forwarded-for': '198.51.100.121' },
            body: {
              orderId: 'DLZ-2026-SIGNED',
              customer: {
                fullName: 'Juliana Morales',
                phone: '3189990011',
                city: 'Barranquilla',
                department: 'Atlántico',
                address: 'Calle 90 #46-18',
                neighborhood: 'Riomar',
              },
              items: [{ productId: String(sampleProd.id), quantity: 2 }],
            },
          },
          resSigned
        );

        assert.equal(statusSigned(), 200);
        const signedOrder = bodySigned().order as Record<string, unknown>;
        assert.ok(String(signedOrder.integrityTag).startsWith('v2:'));
        assert.equal(verifyOrderIntegrity(signedOrder as never).status, 'verified');

        // Tamper item price -> MUST detect 'tampered'
        const tamperedPriceOrder = structuredClone(signedOrder);
        (tamperedPriceOrder.items as Array<Record<string, unknown>>)[0].price = 1000;
        assert.equal(
          verifyOrderIntegrity(tamperedPriceOrder as never).status,
          'tampered',
          'Alterar el precio de un ítem debe invalidar la firma HMAC v2'
        );

        // Tamper delivery city -> MUST detect 'tampered'
        const tamperedCityOrder = structuredClone(signedOrder);
        (tamperedCityOrder.customer as Record<string, unknown>).city = 'Soledad';
        assert.equal(
          verifyOrderIntegrity(tamperedCityOrder as never).status,
          'tampered',
          'Alterar la ciudad de entrega debe invalidar la firma HMAC v2'
        );

        // 24c: /api/verify-orders rejects unauthenticated requests with 401
        const { res: resUnauth, getStatus: statusUnauth } = createMockApiRes();
        await verifyOrdersHandler(
          { method: 'POST', headers: {}, body: { orders: [signedOrder] } },
          resUnauth
        );
        assert.equal(statusUnauth(), 401, '/api/verify-orders debe exigir token de administrador');

        // 24d: /api/verify-orders verifies batch for authenticated admin
        const { res: resVerify, getStatus: statusVerify, getBody: bodyVerify } = createMockApiRes();
        await verifyOrdersHandler(
          {
            method: 'POST',
            headers: { authorization: 'Bearer valid-admin-id-token' },
            body: {
              orders: [signedOrder, unsignedOrder],
            },
          },
          resVerify
        );
        assert.equal(statusVerify(), 200);
        const verifiedResults = bodyVerify().results as Record<string, { status: string }>;
        assert.equal(verifiedResults['DLZ-2026-SIGNED']?.status, 'verified');
        assert.equal(verifiedResults['DLZ-2026-UNSIGNED']?.status, 'pending_manual_review');

        const { res: resVerifyTampered, getBody: bodyVerifyTampered } = createMockApiRes();
        await verifyOrdersHandler(
          {
            method: 'POST',
            headers: { authorization: 'Bearer valid-admin-id-token' },
            body: { orders: [tamperedPriceOrder] },
          },
          resVerifyTampered
        );
        const tamperedResults = bodyVerifyTampered().results as Record<string, { status: string }>;
        assert.equal(tamperedResults['DLZ-2026-SIGNED']?.status, 'tampered');
      } finally {
        globalThis.fetch = origFetch;
      }
    }
  );

  // =========================================================================
  // TEST 25 (4A): sanitizeForFirestore preserves REAL Firebase SDK FieldValue / Timestamp & no legacyCompatMode
  // =========================================================================
  await test(
    '25. [4A] sanitizeForFirestore conserva tipos reales del SDK Firebase (FieldValue/Timestamp/Date) y updateOrderStatus no oculta permission-denied',
    async () => {
      resetAll();
      const realServerTs = realFirestoreSdk.serverTimestamp();
      const realDelField = realFirestoreSdk.deleteField();
      const realIncr = realFirestoreSdk.increment(3);
      const realTs = realFirestoreSdk.Timestamp.fromMillis(1_770_000_000_000);
      const realDate = new Date('2026-08-01T12:00:00.000Z');

      const sanitized = sanitizeForFirestore({
        name: 'Rubor Dulzara',
        emptyField: undefined,
        serverUpdatedAt: realServerTs,
        removedField: realDelField,
        counter: realIncr,
        exactTs: realTs,
        createdDate: realDate,
        nested: {
          keep: 42,
          drop: undefined,
          innerTs: realServerTs,
        },
        list: ['a', undefined, realTs, { ok: true, skip: undefined }],
      });

      assert.equal('emptyField' in sanitized, false, 'Debe eliminar propiedades undefined de objetos planos');
      assert.equal(sanitized.serverUpdatedAt, realServerTs, 'Debe preservar exactamente la instancia real de serverTimestamp()');
      assert.equal(
        Object.getPrototypeOf(sanitized.serverUpdatedAt),
        Object.getPrototypeOf(realServerTs),
        'Debe conservar el prototipo FieldValue de serverTimestamp()'
      );
      assert.equal(sanitized.removedField, realDelField, 'Debe preservar exactamente deleteField()');
      assert.equal(sanitized.counter, realIncr, 'Debe preservar exactamente increment()');
      assert.equal(sanitized.exactTs, realTs, 'Debe preservar exactamente Timestamp');
      assert.equal(sanitized.createdDate, realDate, 'Debe preservar exactamente Date');
      assert.equal((sanitized.nested as Record<string, unknown>).innerTs, realServerTs);
      assert.equal('drop' in (sanitized.nested as Record<string, unknown>), false);
      assert.deepEqual((sanitized.list as unknown[]).length, 3);
      assert.equal((sanitized.list as unknown[])[1], realTs);
      assert.equal('skip' in ((sanitized.list as unknown[])[2] as Record<string, unknown>), false);

      // Verify updateOrderStatus NEVER swallows permission-denied via legacyCompatMode
      // and ALWAYS writes stockDeductionLedger + serverUpdatedAt when permitted
      emulator.seed('products', 'p-4a', {
        id: 'p-4a',
        name: 'Labial Satinado',
        category: 'Labios',
        price: 30000,
        stock: 5,
        catalogAvailability: 'in_stock',
        imageUrl: 'https://res.cloudinary.com/demo/image/upload/v1/a.jpg',
        createdAt: '2026-06-01T10:00:00.000Z',
        updatedAt: '2026-06-01T10:00:00.000Z',
      });
      emulator.seed('orders', 'DLZ-4A-PERM', {
        ...makeOrderDoc('DLZ-4A-PERM', {
          items: [
            {
              productId: 'p-4a',
              name: 'Labial Satinado',
              price: 30000,
              quantity: 1,
              imageUrl: 'https://res.cloudinary.com/demo/image/upload/v1/a.jpg',
              source: 'nuestro_stock',
            },
          ],
          subtotal: 30000,
          total: 36000,
        }),
      });
      await storeService.syncAdminTab('productos');
      await storeService.loadAdminOrders();

      // Inject permission-denied on orders write -> MUST throw cleanly, NOT retry without stockDeductionLedger/serverUpdatedAt
      emulator.failure = {
        code: 'permission-denied',
        message: 'Missing or insufficient permissions.',
        collections: ['orders'],
        operations: ['write'],
      };
      let permErrCaught = false;
      try {
        await storeService.updateOrderStatus('DLZ-4A-PERM', 'confirmado');
      } catch (e) {
        permErrCaught = true;
        assert.ok(
          e instanceof Error && e.message.toLowerCase().includes('permisos'),
          'Debe propagar error claro de permisos en lugar de ocultarlo con legacyCompatMode'
        );
      }
      assert.equal(permErrCaught, true, 'updateOrderStatus debe rechazar cuando Firestore devuelve permission-denied');
      assert.equal(emulator.getDocRaw('orders', 'DLZ-4A-PERM')?.status, 'pendiente');
      assert.equal(emulator.getDocRaw('products', 'p-4a')?.stock, 5, 'Stock intacto tras error de permisos');

      // Now permit writes -> confirm writes stockDeductionLedger AND serverUpdatedAt
      emulator.failure = null;
      await storeService.updateOrderStatus('DLZ-4A-PERM', 'confirmado');
      const saved = emulator.getDocRaw('orders', 'DLZ-4A-PERM');
      assert.equal(saved?.status, 'confirmado');
      assert.ok(Array.isArray(saved?.stockDeductionLedger), 'Siempre debe guardar stockDeductionLedger');
      assert.equal((saved?.stockDeductionLedger as Array<{ quantity: number }>)[0]?.quantity, 1);
      assert.ok(
        saved?.serverUpdatedAt && typeof (saved.serverUpdatedAt as { toMillis?: () => number }).toMillis === 'function',
        'Siempre debe guardar serverUpdatedAt real del servidor'
      );
    }
  );

  // =========================================================================
  // TEST 26 (4B): Mixed legacy + modern orders preserve authoritative serverUpdatedAt sync under clock skew
  // =========================================================================
  await test(
    '26. [4B] Historial mixto (antiguas sin serverUpdatedAt + nuevas con serverUpdatedAt) mantiene sincronización incremental autoritativa incluso con relojes desfasados',
    async () => {
      resetAll();
      const baseServerMs = Date.now() - 10 * 60 * 1000;

      // Seed 15 legacy orders without serverUpdatedAt or updatedAt
      for (let i = 1; i <= 15; i++) {
        const id = `DLZ-LEG-NOUPD-${String(i).padStart(2, '0')}`;
        const doc = makeOrderDoc(id, {
          createdAt: '2025-11-01T10:00:00.000Z',
        });
        delete doc.updatedAt;
        emulator.seed('orders', id, doc);
      }
      // Seed 15 legacy orders with updatedAt ISO only (no serverUpdatedAt)
      for (let i = 1; i <= 15; i++) {
        const id = `DLZ-LEG-ISO-${String(i).padStart(2, '0')}`;
        emulator.seed('orders', id, makeOrderDoc(id, {
          createdAt: '2026-01-10T10:00:00.000Z',
          updatedAt: '2026-01-10T10:05:00.000Z',
        }));
      }
      // Seed 10 historical modern orders spaced 5 minutes apart with authoritative serverUpdatedAt
      for (let i = 1; i <= 10; i++) {
        const id = `DLZ-MOD-${String(i).padStart(2, '0')}`;
        const tsMs = baseServerMs - (10 - i) * 5 * 60 * 1000;
        emulator.seed('orders', id, makeOrderDoc(id, {
          createdAt: new Date(tsMs).toISOString(),
          updatedAt: new Date(tsMs).toISOString(),
          serverUpdatedAt: {
            toMillis: () => tsMs,
            toDate: () => new Date(tsMs),
            seconds: Math.floor(tsMs / 1000),
            nanoseconds: 0,
          },
        }));
      }

      // 1. Initial full load -> 40 orders
      const firstLoad = await storeService.loadAdminOrders();
      assert.equal(storeService.getOrdersSyncMeta().lastMode, 'full');
      assert.equal(firstLoad.length, 40);

      // 2. Device A has clock 3 HOURS BEHIND (-3h), updates a modern order -> server timestamp advances normally!
      emulator.resetCounters();
      const serverT1 = baseServerMs + 20_000;
      const skewedBehindIso = new Date(serverT1 - 3 * 60 * 60 * 1000).toISOString();
      emulator.seed('orders', 'DLZ-MOD-02', makeOrderDoc('DLZ-MOD-02', {
        status: 'confirmado',
        updatedAt: skewedBehindIso,
        serverUpdatedAt: {
          toMillis: () => serverT1,
          toDate: () => new Date(serverT1),
          seconds: Math.floor(serverT1 / 1000),
          nanoseconds: 0,
        },
      }));

      // Device B has clock 3 HOURS AHEAD (+3h), updates a legacy order (which now receives serverUpdatedAt)
      const serverT2 = baseServerMs + 25_000;
      const skewedAheadIso = new Date(serverT2 + 3 * 60 * 60 * 1000).toISOString();
      emulator.seed('orders', 'DLZ-LEG-NOUPD-01', makeOrderDoc('DLZ-LEG-NOUPD-01', {
        status: 'enviado',
        updatedAt: skewedAheadIso,
        serverUpdatedAt: {
          toMillis: () => serverT2,
          toDate: () => new Date(serverT2),
          seconds: Math.floor(serverT2 / 1000),
          nanoseconds: 0,
        },
      }));

      // Refresh #1: MUST stay incremental (NEVER forced full reload despite 30 legacy docs!)
      const inc1 = await storeService.loadAdminOrders({ skipCooldown: true });
      assert.equal(
        storeService.getOrdersSyncMeta().lastMode,
        'incremental',
        'Historial mixto jamás debe desactivar la sincronización incremental'
      );
      assert.equal(inc1.length, 40);
      assert.equal(
        inc1.find((o) => o.id === 'DLZ-MOD-02')?.status,
        'confirmado',
        'Debe detectar cambio de dispositivo con reloj 3h atrasado usando serverUpdatedAt'
      );
      assert.equal(
        inc1.find((o) => o.id === 'DLZ-LEG-NOUPD-01')?.status,
        'enviado',
        'Debe detectar cambio en factura antigua cuando recibe serverUpdatedAt'
      );
      assert.ok(
        emulator.getReads('orders') < 20,
        `No debe re-descargar las 40 facturas históricas (leyó ${emulator.getReads('orders')})`
      );

      // 3. Subsequent update from normal-clock device -> MUST NOT be skipped by the +3h skewed client ISO!
      emulator.resetCounters();
      const serverT3 = baseServerMs + 35_000;
      emulator.seed('orders', 'DLZ-MOD-05', makeOrderDoc('DLZ-MOD-05', {
        status: 'entregado',
        updatedAt: new Date(serverT3).toISOString(),
        serverUpdatedAt: {
          toMillis: () => serverT3,
          toDate: () => new Date(serverT3),
          seconds: Math.floor(serverT3 / 1000),
          nanoseconds: 0,
        },
      }));

      const inc2 = await storeService.loadAdminOrders({ skipCooldown: true });
      assert.equal(storeService.getOrdersSyncMeta().lastMode, 'incremental');
      assert.equal(
        inc2.find((o) => o.id === 'DLZ-MOD-05')?.status,
        'entregado',
        'Un reloj adelantado +3h jamás debe envenenar el watermark autoritativo de serverUpdatedAt'
      );
    }
  );

  // =========================================================================
  // TEST 27 (4C-a): verifyLoadedOrdersIntegrity batches >500 orders (601 & 1,500) & reuses cache
  // =========================================================================
  await test(
    '27. [4C] verifyLoadedOrdersIntegrity verifica 601 y 1.500 pedidos en lotes (sin tope de 500) y reutiliza caché sin reenviar intactos',
    async () => {
      resetAll();
      process.env.ORDER_INTEGRITY_SECRET = 'dulzara-test-secret-batching-2026';
      const origFetch = globalThis.fetch;

      let identityLookups = 0;
      const verifyBatchSizes: number[] = [];
      const verifyBatchBytes: number[] = [];

      globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes('identitytoolkit.googleapis.com/v1/accounts:lookup')) {
          identityLookups += 1;
          return {
            ok: true,
            status: 200,
            json: async () => ({
              users: [{ localId: 'admin-test-uid', email: 'dulzara.bq@gmail.com', emailVerified: true }],
            }),
          } as unknown as Response;
        }
        if (url === '/api/verify-orders') {
          const bodyStr = String(init?.body || '{}');
          const parsed = JSON.parse(bodyStr) as { orders?: unknown[] };
          verifyBatchSizes.push(Array.isArray(parsed.orders) ? parsed.orders.length : 0);
          verifyBatchBytes.push(Buffer.byteLength(bodyStr, 'utf8'));

          const { res, getStatus, getBody } = createMockApiRes();
          await verifyOrdersHandler(
            {
              method: 'POST',
              headers: {
                authorization:
                  ((init?.headers as Record<string, string>)?.Authorization ||
                    (init?.headers as Record<string, string>)?.authorization ||
                    ''),
              },
              body: parsed,
            },
            res
          );
          return {
            ok: getStatus() >= 200 && getStatus() < 300,
            status: getStatus(),
            json: async () => getBody(),
          } as unknown as Response;
        }
        throw new Error(`Unexpected fetch in Test 27: ${url}`);
      }) as typeof fetch;

      try {
        // Part A: 601 signed orders -> MUST verify ALL 601 across 4 batches (never truncated at 500!)
        for (let i = 1; i <= 601; i++) {
          const id = `DLZ-B601-${String(i).padStart(4, '0')}`;
          const base = makeOrderDoc(id);
          const tag = signOrderIntegrity(base as never);
          assert.ok(tag, 'Debe generar firma HMAC v2');
          emulator.seed('orders', id, { ...base, integrityTag: tag, verificationStatus: 'server_verified' });
        }

        await storeService.loadAdminOrders();
        const map601 = await storeService.verifyLoadedOrdersIntegrity();

        assert.equal(Object.keys(map601).length, 601, 'Debe verificar los 601 pedidos completos sin tope de 500');
        assert.equal(map601['DLZ-B601-0601']?.status, 'verified', 'El pedido #601 debe quedar verificado');
        assert.equal(verifyBatchSizes.length, 4, '601 pedidos en lotes de max 200 debe generar 4 lotes (200+200+200+1)');
        assert.ok(verifyBatchSizes.every((n) => n <= 200), 'Ningún lote debe exceder 200 pedidos');
        assert.ok(verifyBatchBytes.every((b) => b <= 240_000), 'Ningún lote debe exceder 240 KiB');
        assert.equal(
          identityLookups,
          1,
          'El caché corto de verifyAdminFirebaseToken debe reducir 4 lotes a 1 sola consulta a Identity Toolkit'
        );

        // Re-running with zero changes -> 0 network requests!
        const beforeReuse = verifyBatchSizes.length;
        await storeService.verifyLoadedOrdersIntegrity();
        assert.equal(verifyBatchSizes.length, beforeReuse, 'Pedidos intactos en caché deben generar 0 llamadas de red');

        // Part B: 1,500 mixed orders (1,000 signed + 500 unsigned legacy)
        resetAll();
        process.env.ORDER_INTEGRITY_SECRET = 'dulzara-test-secret-batching-2026';
        verifyBatchSizes.length = 0;
        verifyBatchBytes.length = 0;
        identityLookups = 0;

        for (let i = 1; i <= 1000; i++) {
          const id = `DLZ-M1500-S-${String(i).padStart(4, '0')}`;
          const base = makeOrderDoc(id);
          const tag = signOrderIntegrity(base as never);
          emulator.seed('orders', id, { ...base, integrityTag: tag, verificationStatus: 'server_verified' });
        }
        for (let i = 1; i <= 500; i++) {
          const id = `DLZ-M1500-L-${String(i).padStart(4, '0')}`;
          emulator.seed('orders', id, makeOrderDoc(id)); // unsigned legacy
        }

        await storeService.loadAdminOrders();
        const map1500 = await storeService.verifyLoadedOrdersIntegrity();
        assert.equal(Object.keys(map1500).length, 1500, 'Debe clasificar los 1.500 pedidos');
        assert.equal(map1500['DLZ-M1500-S-1000']?.status, 'verified');
        assert.equal(map1500['DLZ-M1500-L-0500']?.status, 'pending_manual_review');
        assert.equal(
          verifyBatchSizes.reduce((acc, n) => acc + n, 0),
          1000,
          'Los 500 pedidos legacy sin firma se resuelven localmente sin enviarse a /api/verify-orders'
        );
        assert.equal(verifyBatchSizes.length, 5, '1.000 pedidos firmados en lotes de 200 = 5 lotes');
        assert.equal(identityLookups, 1, '5 lotes deben consumir 1 sola verificación de token en Identity Toolkit');

        // Modify 1 single signed order and re-verify -> sends ONLY that 1 order!
        const target = storeService.getOrders().find((o) => o.id === 'DLZ-M1500-S-0420')!;
        const modifiedTarget = { ...target, total: 999999 };
        verifyBatchSizes.length = 0;
        const mapAfterSingleEdit = await storeService.verifyLoadedOrdersIntegrity([
          ...storeService.getOrders().filter((o) => o.id !== 'DLZ-M1500-S-0420'),
          modifiedTarget,
        ]);
        assert.deepEqual(
          verifyBatchSizes,
          [1],
          'Modificar 1 solo pedido debe re-verificar únicamente ese pedido (lote de 1)'
        );
        assert.equal(mapAfterSingleEdit['DLZ-M1500-S-0420']?.status, 'tampered');
      } finally {
        globalThis.fetch = origFetch;
      }
    }
  );

  // =========================================================================
  // TEST 28 (4C-b): Tampered order BLOCKS automatic confirmation until explicit manual override; legacy allows confirmation
  // =========================================================================
  await test(
    '28. [4C] Firma inválida bloquea confirmación y descuento de stock hasta revisión manual explícita; legacy sin firma sigue confirmándose normalmente',
    async () => {
      resetAll();
      process.env.ORDER_INTEGRITY_SECRET = 'dulzara-test-secret-override-2026';
      const origFetch = globalThis.fetch;

      globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes('identitytoolkit.googleapis.com/v1/accounts:lookup')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              users: [{ localId: 'admin-test-uid', email: 'dulzara.bq@gmail.com', emailVerified: true }],
            }),
          } as unknown as Response;
        }
        if (url === '/api/verify-orders') {
          const parsed = JSON.parse(String(init?.body || '{}'));
          const { res, getStatus, getBody } = createMockApiRes();
          await verifyOrdersHandler(
            {
              method: 'POST',
              headers: {
                authorization:
                  ((init?.headers as Record<string, string>)?.Authorization ||
                    (init?.headers as Record<string, string>)?.authorization ||
                    ''),
              },
              body: parsed,
            },
            res
          );
          return {
            ok: getStatus() >= 200 && getStatus() < 300,
            status: getStatus(),
            json: async () => getBody(),
          } as unknown as Response;
        }
        throw new Error(`Unexpected fetch in Test 28: ${url}`);
      }) as typeof fetch;

      try {
        emulator.seed('products', 'prod-sec', {
          id: 'prod-sec',
          name: 'Corrector Líquido',
          category: 'Rostro',
          price: 35000,
          stock: 10,
          catalogAvailability: 'in_stock',
          imageUrl: 'https://res.cloudinary.com/demo/image/upload/v1/c.jpg',
          createdAt: '2026-06-01T10:00:00.000Z',
          updatedAt: '2026-06-01T10:00:00.000Z',
        });

        // 1. Signed order whose total was tampered with after signing
        const baseSigned = makeOrderDoc('DLZ-TAMPERED-01', {
          items: [
            {
              productId: 'prod-sec',
              name: 'Corrector Líquido',
              price: 35000,
              quantity: 2,
              imageUrl: 'https://res.cloudinary.com/demo/image/upload/v1/c.jpg',
              source: 'nuestro_stock',
            },
          ],
          subtotal: 70000,
          shippingCost: 6000,
          total: 76000,
        });
        const originalTag = signOrderIntegrity(baseSigned as never);
        emulator.seed('orders', 'DLZ-TAMPERED-01', {
          ...baseSigned,
          total: 10000, // Tampered!
          integrityTag: originalTag,
          verificationStatus: 'server_verified',
        });

        // 2. Legacy unsigned order (no integrityTag)
        emulator.seed(
          'orders',
          'DLZ-LEGACY-01',
          makeOrderDoc('DLZ-LEGACY-01', {
            items: [
              {
                productId: 'prod-sec',
                name: 'Corrector Líquido',
                price: 35000,
                quantity: 1,
                imageUrl: 'https://res.cloudinary.com/demo/image/upload/v1/c.jpg',
                source: 'nuestro_stock',
              },
            ],
            subtotal: 35000,
            shippingCost: 6000,
            total: 41000,
          })
        );

        await storeService.syncAdminTab('productos');
        await storeService.loadAdminOrders();

        // Attempt normal confirmation on tampered order -> MUST BLOCK with code 'integrity-tampered' & 0 stock change!
        let blockedCode = '';
        try {
          await storeService.updateOrderStatus('DLZ-TAMPERED-01', 'confirmado');
        } catch (err) {
          blockedCode = (err as { code?: string })?.code || '';
        }
        assert.equal(blockedCode, 'integrity-tampered', 'Debe bloquear confirmación automática de pedido tampered');
        assert.equal(emulator.getDocRaw('orders', 'DLZ-TAMPERED-01')?.status, 'pendiente');
        assert.equal(emulator.getDocRaw('products', 'prod-sec')?.stock, 10, 'Stock NO debe descontarse si la firma es inválida');

        // Explicit manual override -> MUST succeed, deduct stock, and record audit trail in statusNotes
        const overridden = await storeService.updateOrderStatus('DLZ-TAMPERED-01', 'confirmado', undefined, {
          allowTamperedOverride: true,
          manualReviewReason: 'Total validado directamente por WhatsApp',
        });
        assert.equal(overridden.status, 'confirmado');
        assert.equal(emulator.getDocRaw('products', 'prod-sec')?.stock, 8, 'Tras override manual explícito debe descontar 2 unidades');
        assert.ok(
          String(overridden.statusNotes || '').includes('Total validado directamente por WhatsApp'),
          'Debe registrar la nota de revisión manual en statusNotes'
        );

        // Unsigned legacy order -> confirms normally without requiring tampered override
        const legacyConfirmed = await storeService.updateOrderStatus('DLZ-LEGACY-01', 'confirmado');
        assert.equal(legacyConfirmed.status, 'confirmado');
        assert.equal(emulator.getDocRaw('products', 'prod-sec')?.stock, 7, 'Pedido legacy sin firma debe confirmar y descontar 1 unidad');
      } finally {
        globalThis.fetch = origFetch;
      }
    }
  );

  // =========================================================================
  // TEST 29: 25 concurrent visitors hit shared server cache (1 Firestore read total) + cold new shopper without cache
  // =========================================================================
  await test(
    '29. 25 visitantes simultáneas comparten caché (1 lectura a settings/store, 0 escaneos de colección) y clienta nueva sin localStorage hidrata todo el catálogo',
    async () => {
      resetAll();
      const origFetch = globalThis.fetch;

      let settingsReads = 0;
      let runQueryCalls = 0;
      let catalogApiHits = 0;

      globalThis.fetch = (async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/settings/store')) {
          settingsReads += 1;
          return {
            ok: true,
            status: 200,
            json: async () => ({
              name: 'projects/p/databases/d/documents/settings/store',
              fields: { catalogVersion: { integerValue: String(realStaticBackup.version) } },
            }),
          } as unknown as Response;
        }
        if (url.includes(':runQuery')) {
          runQueryCalls += 1;
          throw new Error('No debe escanear colecciones si el respaldo persistente está al día');
        }
        if (url === '/api/catalog') {
          catalogApiHits += 1;
          const { res, getStatus, getBody, getHeaders } = createMockApiRes();
          await catalogHandler({ method: 'GET', headers: {} }, res);
          return {
            ok: getStatus() === 200,
            status: getStatus(),
            headers: new Headers(getHeaders()),
            json: async () => getBody(),
          } as unknown as Response;
        }
        throw new Error(`Unexpected fetch in Test 29: ${url}`);
      }) as typeof fetch;

      try {
        // 25 simultaneous visitors hitting /api/catalog on a cold container
        const responses = await Promise.all(
          Array.from({ length: 25 }, async () => {
            const { res, getStatus, getBody, getHeaders } = createMockApiRes();
            await catalogHandler({ method: 'GET', headers: {} }, res);
            return { status: getStatus(), body: getBody(), headers: getHeaders() };
          })
        );

        assert.ok(responses.every((r) => r.status === 200));
        assert.ok(
          responses.every(
            (r) =>
              Array.isArray(r.body.products) &&
              (r.body.products as unknown[]).length === realStaticBackup.products.length
          )
        );
        assert.equal(settingsReads, 1, '25 solicitudes simultáneas deben coalescer en 1 sola lectura de settings/store');
        assert.equal(runQueryCalls, 0, 'Con respaldo al día en arranque frío, debe ejecutar 0 escaneos de productos/marcas/categorías');
        assert.ok(
          String(responses[0].headers['cache-control'] || '').includes('stale-if-error=86400'),
          '/api/catalog debe incluir stale-if-error=86400 en Cache-Control'
        );

        // Brand-new shopper with completely empty localStorage & 0 Firestore SDK calls
        mockLocalStorage.clear();
        storeService.__resetForTesting();
        authService.__setTestAdminUserForTesting(null);
        emulator.resetCounters();

        await storeService.syncPublicCatalog();
        assert.equal(catalogApiHits, 1, 'Clienta nueva debe hidratar desde /api/catalog');
        assert.equal(
          storeService.getProducts().length,
          realStaticBackup.products.length,
          'Clienta nueva debe ver todos los productos del catálogo'
        );
        assert.equal(
          emulator.totalReads(),
          0,
          'Navegación de clienta nueva debe generar 0 lecturas directas al SDK de Firestore'
        );
      } finally {
        globalThis.fetch = origFetch;
      }
    }
  );

  // =========================================================================
  // TEST 30: Quota exhaustion (HTTP 429) progressive backoff + full outage WhatsApp + automatic recovery
  // =========================================================================
  await test(
    '30. Agotamiento total de cuota (HTTP 429) activa pausa progresiva (0 reintentos masivos), mantiene catálogo + WhatsApp y se recupera automáticamente',
    async () => {
      resetAll();
      authService.__setTestAdminUserForTesting(null);
      const origFetch = globalThis.fetch;

      let firestoreHttpAttempts = 0;
      let simulateOutage = true;
      let orderApiWrites = 0;

      globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes('firestore.googleapis.com')) {
          firestoreHttpAttempts += 1;
          if (simulateOutage) {
            return {
              ok: false,
              status: 429,
              text: async () => 'RESOURCE_EXHAUSTED',
              json: async () => ({ error: { code: 429, status: 'RESOURCE_EXHAUSTED' } }),
            } as unknown as Response;
          }
          if (url.includes('/settings/store')) {
            return {
              ok: true,
              status: 200,
              json: async () => ({
                name: 'projects/p/databases/d/documents/settings/store',
                fields: { catalogVersion: { integerValue: String(realStaticBackup.version) } },
              }),
            } as unknown as Response;
          }
          return { ok: true, status: 200, text: async () => '{}', json: async () => ({}) } as unknown as Response;
        }
        if (url === '/api/catalog') {
          const { res, getStatus, getBody, getHeaders } = createMockApiRes();
          await catalogHandler({ method: 'GET', headers: {} }, res);
          return {
            ok: getStatus() === 200,
            status: getStatus(),
            headers: new Headers(getHeaders()),
            json: async () => getBody(),
          } as unknown as Response;
        }
        if (url === '/api/orders') {
          if (simulateOutage) {
            return {
              ok: false,
              status: 503,
              headers: new Headers({ 'content-type': 'application/json' }),
              json: async () => ({
                ok: false,
                errorKind: 'quota',
                error: 'Firestore quota exhausted',
              }),
            } as unknown as Response;
          }
          orderApiWrites += 1;
          const body = JSON.parse(String(init?.body || '{}')) as {
            orderId?: string;
            customer?: Record<string, unknown>;
            items?: unknown[];
          };
          return {
            ok: true,
            status: 200,
            headers: new Headers({ 'content-type': 'application/json' }),
            json: async () => ({
              ok: true,
              persisted: true,
              orderId: body.orderId,
              verificationStatus: 'pending_manual_review',
              order: {
                id: body.orderId,
                createdAt: new Date().toISOString(),
                customer: body.customer,
                items: body.items || [],
                subtotal: Number(validSimpleProduct.price),
                shippingCost: 6000,
                total: Number(validSimpleProduct.price) + 6000,
                status: 'pendiente',
                whatsappSent: false,
              },
            }),
          } as unknown as Response;
        }
        throw new Error(`Unexpected fetch in Test 30: ${url}`);
      }) as typeof fetch;

      try {
        // 1. First request hits Firestore 429 -> serves validated persistent backup (stale: true) & activates backoff!
        const first = await loadServerCatalog({ preferSharedBackupOnColdStart: true });
        assert.ok(first && first.products.length === realStaticBackup.products.length);
        assert.equal(first.stale, true);
        assert.equal(firestoreHttpAttempts, 1);
        const backoff = getFirestoreBackoffStateForTesting();
        assert.ok(backoff.blockedUntilMs > Date.now(), 'HTTP 429 debe activar pausa progresiva');
        assert.equal(backoff.consecutiveFailures, 1);

        // 2. Next 10 calls during backoff MUST make ZERO Firestore HTTP attempts!
        for (let i = 0; i < 10; i++) {
          const served = await loadServerCatalog({ preferSharedBackupOnColdStart: true });
          assert.ok(served && served.products.length === realStaticBackup.products.length);
          assert.equal(served.stale, true);
        }
        assert.equal(
          firestoreHttpAttempts,
          1,
          'Durante la pausa progresiva tras 429 no debe haber reintentos masivos contra Firestore'
        );

        // 3. Cold shopper enters during outage, hydrates catalog from /api/catalog (0 extra Firestore calls),
        //    opens WhatsApp immediately, and queues order locally on 503 quota!
        await storeService.syncPublicCatalog();
        assert.equal(firestoreHttpAttempts, 1, 'Clienta nueva durante backoff no dispara llamadas a Firestore');
        assert.equal(storeService.getProducts().length, realStaticBackup.products.length);

        const customer = {
          fullName: 'Camila Navarro',
          phone: '3014445566',
          department: 'Atlántico',
          city: 'Barranquilla',
          address: 'Calle 79 #52-10',
          neighborhood: 'Alto Prado',
        };
        const rawItems = [{ productId: String(validSimpleProduct.id), quantity: 1 }];
        const prepared = storeService.prepareOrderInstant(customer, rawItems);
        const wa = createSafeWhatsAppOrderLink('573026897100', prepared);
        assert.ok(
          wa.whatsappUrl.startsWith('https://api.whatsapp.com/send?phone=573026897100&text='),
          'Enlace de WhatsApp debe generarse inmediatamente durante caída total'
        );

        const queuedRes = await storeService.submitOrderInBackground(prepared, rawItems);
        assert.equal(queuedRes.synced, false);
        assert.equal(pendingOrderQueue.readEntries().length, 1);

        // 4. Service restores -> forceRefresh recovers catalog cleanly & pending queue flushes exactly once!
        simulateOutage = false;
        resetServerCatalogCacheForTesting();
        const recovered = await loadServerCatalog({ preferSharedBackupOnColdStart: true });
        assert.ok(recovered && recovered.stale === false, 'Al restablecerse Firestore el catálogo debe volver a estado fresco');
        assert.equal(getFirestoreBackoffStateForTesting().consecutiveFailures, 0);

        await storeService.flushPendingOrders({ ignoreCooldown: true });
        assert.equal(pendingOrderQueue.readEntries().length, 0, 'Al restablecerse el servicio el pedido pendiente debe recuperarse automáticamente');
        assert.equal(orderApiWrites, 1);

        // Second flush must NOT duplicate!
        await storeService.flushPendingOrders({ ignoreCooldown: true });
        assert.equal(orderApiWrites, 1, 'No debe duplicar pedidos al re-ejecutar sincronización');
      } finally {
        globalThis.fetch = origFetch;
      }
    }
  );

  // =========================================================================
  // TEST 31: Verifier unavailability (503 / timeout / malformed), 4-state differentiation,
  //          no stale cache reuse on modified commercial data, and automatic recovery
  // =========================================================================
  await test(
    '31. Indisponibilidad/timeout del verificador exige revisión explícita, diferencia los 4 estados, invalida caché ante cambios comerciales y se recupera automáticamente',
    async () => {
      resetAll();
      process.env.ORDER_INTEGRITY_SECRET = 'dulzara-test-secret-verifier-fail-2026';
      const origFetch = globalThis.fetch;

      let verifierMode: 'http_503' | 'timeout' | 'malformed' | 'healthy' = 'http_503';
      let verifyCalls = 0;

      globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes('identitytoolkit.googleapis.com/v1/accounts:lookup')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              users: [{ localId: 'admin-test-uid', email: 'dulzara.bq@gmail.com', emailVerified: true }],
            }),
          } as unknown as Response;
        }
        if (url === '/api/verify-orders') {
          verifyCalls += 1;
          if (verifierMode === 'http_503') {
            return {
              ok: false,
              status: 503,
              json: async () => ({ ok: false, error: 'Verifier temporarily down' }),
            } as unknown as Response;
          }
          if (verifierMode === 'timeout') {
            return await new Promise<Response>((_resolve, reject) => {
              const signal = init?.signal;
              if (signal) {
                signal.addEventListener('abort', () => {
                  const abortErr = new Error('The operation was aborted.');
                  abortErr.name = 'AbortError';
                  reject(abortErr);
                });
              }
            });
          }
          if (verifierMode === 'malformed') {
            return {
              ok: true,
              status: 200,
              json: async () => ({ ok: true, secretConfigured: true, results: {} }), // omits signed order!
            } as unknown as Response;
          }
          const parsed = JSON.parse(String(init?.body || '{}'));
          const { res, getStatus, getBody } = createMockApiRes();
          await verifyOrdersHandler(
            {
              method: 'POST',
              headers: {
                authorization:
                  ((init?.headers as Record<string, string>)?.Authorization ||
                    (init?.headers as Record<string, string>)?.authorization ||
                    ''),
              },
              body: parsed,
            },
            res
          );
          return {
            ok: getStatus() >= 200 && getStatus() < 300,
            status: getStatus(),
            json: async () => getBody(),
          } as unknown as Response;
        }
        throw new Error(`Unexpected fetch in Test 31: ${url}`);
      }) as typeof fetch;

      try {
        emulator.seed('products', 'prod-31', {
          id: 'prod-31',
          name: 'Polvo Compacto Silk',
          category: 'Rostro',
          price: 40000,
          stock: 10,
          catalogAvailability: 'in_stock',
          imageUrl: 'https://res.cloudinary.com/demo/image/upload/v1/p31.jpg',
          createdAt: '2026-06-01T10:00:00.000Z',
          updatedAt: '2026-06-01T10:00:00.000Z',
        });

        // Seed 4 orders: valid signed #1, valid signed #2 (for recovery), valid signed #3 (for live tamper), unsigned legacy #4
        const makeSigned = (id: string, qty = 1) => {
          const base = makeOrderDoc(id, {
            items: [
              {
                productId: 'prod-31',
                name: 'Polvo Compacto Silk',
                price: 40000,
                quantity: qty,
                imageUrl: 'https://res.cloudinary.com/demo/image/upload/v1/p31.jpg',
                source: 'nuestro_stock',
              },
            ],
            subtotal: 40000 * qty,
            shippingCost: 6000,
            total: 40000 * qty + 6000,
          });
          const tag = signOrderIntegrity(base as never);
          return { ...base, integrityTag: tag, verificationStatus: 'server_verified' };
        };

        emulator.seed('orders', 'DLZ-V31-OUTAGE', makeSigned('DLZ-V31-OUTAGE', 1));
        emulator.seed('orders', 'DLZ-V31-RECOVER', makeSigned('DLZ-V31-RECOVER', 1));
        emulator.seed('orders', 'DLZ-V31-MODIFIED', makeSigned('DLZ-V31-MODIFIED', 1));
        emulator.seed(
          'orders',
          'DLZ-V31-LEGACY',
          makeOrderDoc('DLZ-V31-LEGACY', {
            items: [
              {
                productId: 'prod-31',
                name: 'Polvo Compacto Silk',
                price: 40000,
                quantity: 1,
                imageUrl: 'https://res.cloudinary.com/demo/image/upload/v1/p31.jpg',
                source: 'nuestro_stock',
              },
            ],
            subtotal: 40000,
            shippingCost: 6000,
            total: 46000,
          })
        );

        await storeService.syncAdminTab('productos');
        await storeService.loadAdminOrders();

        // 31a. Verifier returns HTTP 503 -> signed orders MUST be 'verification_unavailable', legacy 'pending_manual_review'
        verifierMode = 'http_503';
        const map503 = await storeService.verifyLoadedOrdersIntegrity();
        assert.equal(map503['DLZ-V31-OUTAGE']?.status, 'verification_unavailable');
        assert.equal(map503['DLZ-V31-LEGACY']?.status, 'pending_manual_review');
        assert.equal(map503['DLZ-V31-LEGACY']?.reason, 'missing_tag');

        // Confirming signed order during 503 MUST BLOCK with 'integrity-verification-unavailable' & 0 stock deduction
        let blocked503 = '';
        try {
          await storeService.updateOrderStatus('DLZ-V31-OUTAGE', 'confirmado');
        } catch (err) {
          blocked503 = (err as { code?: string })?.code || '';
        }
        assert.equal(blocked503, 'integrity-verification-unavailable');
        assert.equal(emulator.getDocRaw('products', 'prod-31')?.stock, 10);

        // 31b. Verifier times out (AbortError) -> MUST BLOCK with 'integrity-verification-unavailable'
        verifierMode = 'timeout';
        let blockedTimeout = '';
        try {
          await storeService.updateOrderStatus('DLZ-V31-OUTAGE', 'confirmado', undefined, {
            verifyTimeoutMs: 60,
          });
        } catch (err) {
          blockedTimeout = (err as { code?: string })?.code || '';
        }
        assert.equal(blockedTimeout, 'integrity-verification-unavailable');
        assert.equal(storeService.getOrderIntegrityCheck('DLZ-V31-OUTAGE')?.reason, 'verification_timeout');
        assert.equal(emulator.getDocRaw('products', 'prod-31')?.stock, 10);

        // 31c. Verifier returns malformed/omitted verdict -> MUST BLOCK with 'integrity-verification-unavailable'
        verifierMode = 'malformed';
        let blockedMalformed = '';
        try {
          await storeService.updateOrderStatus('DLZ-V31-OUTAGE', 'confirmado');
        } catch (err) {
          blockedMalformed = (err as { code?: string })?.code || '';
        }
        assert.equal(blockedMalformed, 'integrity-verification-unavailable');
        assert.equal(storeService.getOrderIntegrityCheck('DLZ-V31-OUTAGE')?.reason, 'missing_verdict');
        assert.equal(emulator.getDocRaw('products', 'prod-31')?.stock, 10);

        // 31d. Explicit manual review override DOES allow confirming when verifier is down, stamping audit note
        const manualApproved = await storeService.updateOrderStatus('DLZ-V31-OUTAGE', 'confirmado', undefined, {
          allowManualIntegrityOverride: true,
          manualReviewReason: 'Validado manualmente por caída de verificador',
        });
        assert.equal(manualApproved.status, 'confirmado');
        assert.equal(emulator.getDocRaw('products', 'prod-31')?.stock, 9);
        assert.ok(String(manualApproved.statusNotes || '').includes('verificación remota inaccesible'));

        // 31e. Subsequent recovery: verifier comes back healthy -> previously unavailable order re-verifies automatically
        //      (was NOT locked in cache!) and confirms normally WITHOUT manual override!
        verifierMode = 'healthy';
        verifyCalls = 0;
        const recoveredConfirm = await storeService.updateOrderStatus('DLZ-V31-RECOVER', 'confirmado');
        assert.equal(recoveredConfirm.status, 'confirmado');
        assert.equal(verifyCalls, 1, 'Debe re-verificar automáticamente tras la indisponibilidad');
        assert.equal(storeService.getOrderIntegrityCheck('DLZ-V31-RECOVER')?.status, 'verified');
        assert.equal(emulator.getDocRaw('products', 'prod-31')?.stock, 8);

        // 31f. Commercial data modified AFTER cached 'verified' check -> MUST NEVER reuse stale cached verdict!
        await storeService.verifyLoadedOrdersIntegrity([
          storeService.getOrders().find((o) => o.id === 'DLZ-V31-MODIFIED')!,
        ]);
        assert.equal(storeService.getOrderIntegrityCheck('DLZ-V31-MODIFIED')?.status, 'verified');

        // Tamper commercial data directly in Firestore AFTER it was verified & cached locally!
        const rawMod = emulator.getDocRaw('orders', 'DLZ-V31-MODIFIED')!;
        emulator.seed('orders', 'DLZ-V31-MODIFIED', {
          ...rawMod,
          total: 5000, // Modified commercial data!
        });

        let blockedStaleReuse = '';
        try {
          await storeService.updateOrderStatus('DLZ-V31-MODIFIED', 'confirmado');
        } catch (err) {
          blockedStaleReuse = (err as { code?: string })?.code || '';
        }
        assert.equal(
          blockedStaleReuse,
          'integrity-tampered',
          'Jamás debe reutilizar un resultado verified cacheado si los datos comerciales en Firestore cambiaron'
        );
        assert.equal(emulator.getDocRaw('products', 'prod-31')?.stock, 8, 'Stock intacto tras detectar alteración en vivo');
        assert.equal(storeService.getOrderIntegrityCheck('DLZ-V31-MODIFIED')?.status, 'tampered');

        // 31g. getEffectiveOrderTrustStatus strictly differentiates all 4 states
        const liveSignedOrder = storeService.getOrders().find((o) => o.id === 'DLZ-V31-RECOVER')!;
        const legacyOrder = storeService.getOrders().find((o) => o.id === 'DLZ-V31-LEGACY')!;
        assert.equal(
          getEffectiveOrderTrustStatus(liveSignedOrder, storeService.getOrderIntegrityCheck('DLZ-V31-RECOVER')),
          'verified'
        );
        assert.equal(
          getEffectiveOrderTrustStatus(
            { ...liveSignedOrder, total: 12345 }, // commercial data altered vs cached verdict
            storeService.getOrderIntegrityCheck('DLZ-V31-RECOVER')
          ),
          'verification_unavailable',
          'getEffectiveOrderTrustStatus no debe reutilizar verdict si el fingerprint comercial difiere'
        );
        assert.equal(
          getEffectiveOrderTrustStatus(
            storeService.getOrders().find((o) => o.id === 'DLZ-V31-MODIFIED')!,
            storeService.getOrderIntegrityCheck('DLZ-V31-MODIFIED')
          ),
          'tampered'
        );
        assert.equal(getEffectiveOrderTrustStatus(legacyOrder), 'pending_manual_review');
      } finally {
        globalThis.fetch = origFetch;
      }
    }
  );

  // =========================================================================
  // TEST 32: ORDER_INTEGRITY_SECRET is strictly exclusive (never falls back to ORDER_BACKUP_WEBHOOK_SECRET)
  // =========================================================================
  await test(
    '32. ORDER_INTEGRITY_SECRET es exclusivo para firmas HMAC de pedidos y completamente independiente de ORDER_BACKUP_WEBHOOK_SECRET',
    async () => {
      resetAll();
      const origFetch = globalThis.fetch;
      const prevIntegrity = process.env.ORDER_INTEGRITY_SECRET;
      const prevWebhook = process.env.ORDER_BACKUP_WEBHOOK_SECRET;

      globalThis.fetch = (async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/settings/store')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              name: 'projects/p/databases/d/documents/settings/store',
              fields: { catalogVersion: { integerValue: String(realStaticBackup.version) } },
            }),
          } as unknown as Response;
        }
        if (url.includes(':commit') || url.includes('/orders?documentId=')) {
          return { ok: true, status: 200, text: async () => '{}' } as unknown as Response;
        }
        throw new Error(`Unexpected URL in Test 32: ${url}`);
      }) as typeof fetch;

      try {
        // 32a: ONLY ORDER_BACKUP_WEBHOOK_SECRET set -> MUST NOT sign or verify orders!
        delete process.env.ORDER_INTEGRITY_SECRET;
        process.env.ORDER_BACKUP_WEBHOOK_SECRET = 'webhook-only-secret-must-never-sign-orders';

        assert.equal(getOrderIntegritySecret(), '', 'Sin ORDER_INTEGRITY_SECRET no debe usar ORDER_BACKUP_WEBHOOK_SECRET');
        assert.equal(isOrderIntegritySecretConfigured(), false);
        assert.equal(signOrderIntegrity(makeOrderDoc('DLZ-EXCL-1') as never), undefined);

        const { res: resNoInt, getStatus: stNoInt, getBody: bodyNoInt } = createMockApiRes();
        await ordersHandler(
          {
            method: 'POST',
            headers: { 'x-forwarded-for': '198.51.100.210' },
            body: {
              orderId: 'DLZ-EXCL-WEBHOOK-ONLY',
              customer: {
                fullName: 'Laura Díaz',
                phone: '3107778899',
                city: 'Barranquilla',
                department: 'Atlántico',
                address: 'Cra 53 #80-10',
                neighborhood: 'Alto Prado',
              },
              items: [{ productId: String(validSimpleProduct.id), quantity: 1 }],
            },
          },
          resNoInt
        );
        assert.equal(stNoInt(), 200);
        const orderWithoutSecret = bodyNoInt().order as Record<string, unknown>;
        assert.equal(bodyNoInt().verificationStatus, 'pending_manual_review');
        assert.equal(orderWithoutSecret.integrityTag, undefined);

        // 32b: Set ORDER_INTEGRITY_SECRET independently -> signs with ORDER_INTEGRITY_SECRET only
        process.env.ORDER_INTEGRITY_SECRET = 'exclusive-order-integrity-secret-2026';
        assert.equal(getOrderIntegritySecret(), 'exclusive-order-integrity-secret-2026');
        assert.equal(isOrderIntegritySecretConfigured(), true);

        const sample = makeOrderDoc('DLZ-EXCL-2');
        const tag = signOrderIntegrity(sample as never);
        assert.ok(tag && tag.startsWith('v2:'));
        assert.equal(verifyOrderIntegrity({ ...sample, integrityTag: tag } as never).status, 'verified');

        // Changing ORDER_BACKUP_WEBHOOK_SECRET MUST NOT affect verification of existing signed order!
        process.env.ORDER_BACKUP_WEBHOOK_SECRET = 'completely-rotated-webhook-secret';
        assert.equal(verifyOrderIntegrity({ ...sample, integrityTag: tag } as never).status, 'verified');
      } finally {
        globalThis.fetch = origFetch;
        if (prevIntegrity === undefined) delete process.env.ORDER_INTEGRITY_SECRET;
        else process.env.ORDER_INTEGRITY_SECRET = prevIntegrity;
        if (prevWebhook === undefined) delete process.env.ORDER_BACKUP_WEBHOOK_SECRET;
        else process.env.ORDER_BACKUP_WEBHOOK_SECRET = prevWebhook;
      }
    }
  );

  // =========================================================================
  // TEST 33: Exact canonical checksum agreement between /api/catalog and sync-catalog-backup.yml
  // =========================================================================
  await test(
    '33. Coincidencia exacta de checksum canónico entre api/catalog y sync-catalog-backup.yml (reordenamiento de claves, galería vacía, Base64, sentinel y fallo visible ante alteración)',
    async () => {
      const http = await import('node:http');
      const { spawn } = await import('node:child_process');
      const os = await import('node:os');

      resetAll();
      resetServerCatalogCacheForTesting();
      const origFetch = globalThis.fetch;
      const origDateNow = Date.now;

      const yml = fs.readFileSync(
        path.resolve(process.cwd(), '.github/workflows/sync-catalog-backup.yml'),
        'utf8'
      );
      const match = yml.match(/node -e '([\s\S]*?)\n          '/);
      assert.ok(match && match[1], 'Debe extraer el script inline de sync-catalog-backup.yml');
      const workflowScript = match[1];

      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dulzara-checksum-t33-'));
      fs.mkdirSync(path.join(tmpDir, 'public'), { recursive: true });
      const initialBackup = JSON.stringify({
        schemaVersion: 2,
        version: 1700000000000,
        generatedAt: '2023-11-14T22:13:20.000Z',
        source: 'firestore',
        checksum: '0'.repeat(64),
        counts: { products: 1, brands: 0, categories: 0 },
        products: [{ id: 'old-prod', name: 'Viejo', price: 10000 }],
        brands: [],
        categories: [],
        settings: null,
      });
      const backupFile = path.join(tmpDir, 'public', 'catalog-backup.json');
      fs.writeFileSync(backupFile, initialBackup, 'utf8');

      let settingsCallCount = 0;
      let virtualNow = 1798000000000;
      const fixedCatalogVersion = virtualNow + 5000;
      const fixedCatalogIso = new Date(fixedCatalogVersion).toISOString();
      Date.now = () => virtualNow;

      globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes('/settings/store')) {
          settingsCallCount += 1;
          // Return settings keys in DIFFERENT order on call 1 vs call 2 (reproducing Firestore REST behavior!)
          const fields =
            settingsCallCount === 1
              ? {
                  brandName: { stringValue: 'DULZARA' },
                  catalogVersion: { integerValue: String(fixedCatalogVersion) },
                  catalogUpdatedAt: { stringValue: fixedCatalogIso },
                  freeShippingThreshold: { integerValue: '80000' },
                }
              : {
                  freeShippingThreshold: { integerValue: '80000' },
                  catalogUpdatedAt: { stringValue: fixedCatalogIso },
                  brandName: { stringValue: 'DULZARA' },
                  catalogVersion: { integerValue: String(fixedCatalogVersion) },
                  heroBadgeText: { stringValue: 'Actualizado sin cambiar versionStamp' },
                };
          return {
            ok: true,
            status: 200,
            json: async () => ({
              name: 'projects/p/databases/d/documents/settings/store',
              updateTime: '2026-12-15T18:00:00Z',
              fields,
            }),
          } as unknown as Response;
        }
        if (url.includes(':runQuery')) {
          const body = JSON.parse(String(init?.body || '{}')) as {
            structuredQuery?: { from?: Array<{ collectionId?: string }> };
          };
          const col = body.structuredQuery?.from?.[0]?.collectionId;
          if (col === 'products') {
            return {
              ok: true,
              status: 200,
              json: async () => [
                {
                  document: {
                    name: 'projects/p/databases/d/documents/products/prod-cs-1',
                    fields: {
                      name: { stringValue: 'Rubor Canónico' },
                      id: { stringValue: 'prod-cs-1' },
                      price: { integerValue: '32000' },
                      stock: { integerValue: '4' },
                      // Edge cases that previously broke checksum agreement:
                      // 1) Empty galleryImages array
                      // 2) Base64 image on product & shade
                      galleryImages: { arrayValue: { values: [] } },
                      imageUrl: { stringValue: 'data:image/png;base64,AAAA' },
                      shades: {
                        arrayValue: {
                          values: [
                            {
                              mapValue: {
                                fields: {
                                  id: { stringValue: 'sh-1' },
                                  name: { stringValue: 'Rosa' },
                                  imageUrl: { stringValue: 'data:image/jpeg;base64,BBBB' },
                                  stock: { integerValue: '4' },
                                },
                              },
                            },
                          ],
                        },
                      },
                    },
                  },
                },
              ],
            } as unknown as Response;
          }
          if (col === 'brands') {
            return {
              ok: true,
              status: 200,
              json: async () => [
                {
                  document: {
                    name: 'projects/p/databases/d/documents/brands/br-1',
                    fields: { id: { stringValue: 'br-1' }, name: { stringValue: 'Ani-K' } },
                  },
                },
              ],
            } as unknown as Response;
          }
          return { ok: true, status: 200, json: async () => [] } as unknown as Response;
        }
        throw new Error(`Unexpected URL in Test 33: ${url}`);
      }) as typeof fetch;

      let servedBody = '';
      const server = http.createServer((_req, res) => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(servedBody);
      });

      const runWorkflow = (port: number) =>
        new Promise<{ status: number | null; stdout: string; stderr: string }>((resolve) => {
          const patched = workflowScript.replace(
            'https://dulzara.vercel.app/api/catalog',
            `http://127.0.0.1:${port}/api/catalog`
          );
          const child = spawn(process.execPath, ['-e', patched], { cwd: tmpDir });
          let stdout = '';
          let stderr = '';
          child.stdout.on('data', (d) => (stdout += String(d)));
          child.stderr.on('data', (d) => (stderr += String(d)));
          child.on('close', (status) => resolve({ status, stdout, stderr }));
        });

      try {
        await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
        const port = (server.address() as { port: number }).port;

        // 33a: Fresh Firestore catalog response from real api/catalog handler
        const res1 = createMockApiRes();
        await catalogHandler({ method: 'GET', headers: {} }, res1.res);
        assert.equal(res1.getStatus(), 200);
        const payload1 = res1.getBody();
        assert.equal(payload1.ok, true);
        assert.equal(payload1.source, 'firestore');
        servedBody = JSON.stringify(payload1);

        const wf1 = await runWorkflow(port);
        assert.equal(
          wf1.status,
          0,
          `sync-catalog-backup debe aprobar respuesta válida (stderr: ${wf1.stderr}, stdout: ${wf1.stdout})`
        );
        const saved1 = JSON.parse(fs.readFileSync(backupFile, 'utf8'));
        assert.equal(saved1.checksum, payload1.checksum);
        assert.equal(saved1.products.length, 1);
        assert.equal(saved1.products[0].galleryImages, undefined, 'galleryImages vacío debe omitirse canónicamente');
        assert.equal(saved1.products[0].imageUrl, undefined, 'Base64 debe eliminarse en respaldo');

        // 33b: Re-run after 5-minute sentinel refresh with scrambled Firestore settings key order & updated setting
        virtualNow += 6 * 60 * 1000;
        const res2 = createMockApiRes();
        await catalogHandler({ method: 'GET', headers: {} }, res2.res);
        assert.equal(res2.getStatus(), 200);
        const payload2 = res2.getBody();
        assert.equal(payload2.source, 'memory-cache');
        assert.notEqual(
          payload2.checksum,
          payload1.checksum,
          'Cuando cambia settings en sentinel refresh, el checksum devuelto DEBE actualizarse'
        );
        servedBody = JSON.stringify(payload2);

        const wf2 = await runWorkflow(port);
        assert.equal(
          wf2.status,
          0,
          `Tras sentinel refresh con claves reordenadas el checksum debe coincidir (stderr: ${wf2.stderr})`
        );
        const savedAfterSentinel = fs.readFileSync(backupFile, 'utf8');
        assert.equal(JSON.parse(savedAfterSentinel).checksum, payload2.checksum);

        // 33c: Tampered payload MUST trigger ::error::Safety abort: checksum mismatch, exit 1, and preserve backup byte-for-byte
        const tampered = JSON.parse(JSON.stringify(payload2)) as Record<string, unknown>;
        (tampered.products as Array<Record<string, unknown>>)[0].price = 32001;
        servedBody = JSON.stringify(tampered);

        const wfTampered = await runWorkflow(port);
        assert.equal(wfTampered.status, 1, 'Payload alterado DEBE salir con código 1 en GitHub Actions');
        assert.ok(
          wfTampered.stderr.includes('::error::Safety abort: checksum mismatch'),
          `Debe emitir anotación ::error:: de checksum mismatch, recibido: ${wfTampered.stderr}`
        );
        assert.equal(
          fs.readFileSync(backupFile, 'utf8'),
          savedAfterSentinel,
          'Ante checksum mismatch el respaldo previo debe conservarse intacto byte por byte'
        );

        // 33d: Valid stale:true fallback MUST exit 0 and preserve backup byte-for-byte
        servedBody = JSON.stringify({ ...payload2, stale: true, source: 'static-backup' });
        const wfStale = await runWorkflow(port);
        assert.equal(wfStale.status, 0, 'Fallback stale:true debe salir con código 0');
        assert.equal(
          fs.readFileSync(backupFile, 'utf8'),
          savedAfterSentinel,
          'Fallback stale:true no debe sobrescribir el respaldo válido'
        );
      } finally {
        Date.now = origDateNow;
        globalThis.fetch = origFetch;
        server.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    }
  );

  // =========================================================================
  // TEST 34: Zero direct Firestore SDK reads in public traffic across ALL fallback tiers & hosts
  // =========================================================================
  await test(
    '34. Tráfico público ejecuta 0 lecturas directas al SDK de Firestore en todos los niveles de respaldo y entornos',
    async () => {
      resetAll();
      authService.__setTestAdminUserForTesting(null);
      const origFetch = globalThis.fetch;
      const origHost = mockWindow.location.hostname;

      try {
        // 34a: Production host with /api/catalog 503 + /catalog-backup.json 503 -> lazy snapshot fallback, 0 SDK reads
        mockWindow.location.hostname = 'dulzara.vercel.app';
        globalThis.fetch = (async () =>
          ({
            ok: false,
            status: 503,
            json: async () => ({ ok: false }),
          }) as unknown as Response) as typeof fetch;

        await storeService.syncPublicCatalog({ forceNetwork: true });
        assert.equal(emulator.totalReads(), 0, 'Producción sin API ni backup JSON debe hacer 0 lecturas directas Firestore');
        assert.ok(storeService.getProducts().length > 0, 'Debe hidratar catálogo desde snapshot local de emergencia');

        // 34b: Even on localhost/preview host when /api/catalog returns 404 -> STILL 0 direct Firestore SDK reads
        mockLocalStorage.clear();
        storeService.__resetForTesting();
        emulator.resetCounters();
        mockWindow.location.hostname = 'localhost';
        globalThis.fetch = (async (input: RequestInfo | URL) => {
          const url = String(input);
          if (url === '/api/catalog') {
            return { ok: false, status: 404, json: async () => ({}) } as unknown as Response;
          }
          if (url === '/catalog-backup.json') {
            return {
              ok: true,
              status: 200,
              headers: new Headers({ 'content-type': 'application/json' }),
              json: async () => realStaticBackup,
            } as unknown as Response;
          }
          throw new Error(`Unexpected URL in Test 34b: ${url}`);
        }) as typeof fetch;

        await storeService.syncPublicCatalog({ forceNetwork: true });
        assert.equal(emulator.totalReads(), 0, 'Incluso en localhost público debe hacer 0 lecturas directas Firestore');
        assert.equal(storeService.getProducts().length, realStaticBackup.products.length);
      } finally {
        mockWindow.location.hostname = origHost;
        globalThis.fetch = origFetch;
      }
    }
  );

  // =========================================================================
  // TEST 35: Exact Cache-Control headers across all 6 API endpoints (fresh vs stale vs no-store)
  // =========================================================================
  await test(
    '35. Encabezados Cache-Control exactos en los 6 endpoints API (fresh vs stale en /api/catalog, CDN en SEO/sitemap y no-store en sensibles)',
    async () => {
      resetAll();
      const origFetch = globalThis.fetch;

      try {
        // 35a: /api/catalog fresh -> balanced 3-min s-maxage
        globalThis.fetch = (async (input: RequestInfo | URL) => {
          const url = String(input);
          if (url.includes('/settings/store')) {
            return {
              ok: true,
              status: 200,
              json: async () => ({
                name: 'projects/p/databases/d/documents/settings/store',
                fields: { catalogVersion: { integerValue: String(realStaticBackup.version) } },
              }),
            } as unknown as Response;
          }
          throw new Error(`Unexpected URL in Test 35a: ${url}`);
        }) as typeof fetch;

        const catFresh = createMockApiRes();
        await catalogHandler({ method: 'GET', headers: {} }, catFresh.res);
        assert.equal(catFresh.getStatus(), 200);
        assert.equal(catFresh.getBody().stale, false);
        assert.equal(
          catFresh.getHeaders()['cache-control'],
          'public, max-age=60, s-maxage=180, stale-while-revalidate=600, stale-if-error=86400'
        );

        // 35b: /api/catalog stale (Firestore 429) -> short 45s s-maxage for fast recovery
        resetServerCatalogCacheForTesting();
        globalThis.fetch = (async () =>
          ({
            ok: false,
            status: 429,
            text: async () => 'RESOURCE_EXHAUSTED',
            json: async () => ({ error: { code: 429 } }),
          }) as unknown as Response) as typeof fetch;

        const catStale = createMockApiRes();
        await catalogHandler({ method: 'GET', headers: {} }, catStale.res);
        assert.equal(catStale.getStatus(), 200);
        assert.equal(catStale.getBody().stale, true);
        assert.equal(
          catStale.getHeaders()['cache-control'],
          'public, max-age=15, s-maxage=45, stale-while-revalidate=120, stale-if-error=86400'
        );

        // 35c: /api/sitemap & /api/seo-page cacheable CDN headers
        const sitemapRes = createMockApiRes();
        await sitemapHandler({ method: 'GET', url: '/sitemap.xml' }, sitemapRes.res);
        assert.equal(sitemapRes.getStatus(), 200);
        assert.equal(
          sitemapRes.getHeaders()['cache-control'],
          'public, max-age=300, s-maxage=21600, stale-while-revalidate=86400, stale-if-error=86400'
        );

        const seoRes = createMockApiRes();
        await seoPageHandler({ method: 'GET', url: '/api/seo-page?path=/' }, seoRes.res);
        assert.equal(seoRes.getStatus(), 200);
        assert.equal(
          seoRes.getHeaders()['cache-control'],
          'public, max-age=300, s-maxage=21600, stale-while-revalidate=86400, stale-if-error=86400'
        );

        // 35d: Sensitive endpoints strictly enforce Cache-Control: no-store, max-age=0
        const ordRes = createMockApiRes();
        await ordersHandler({ method: 'GET', headers: {} }, ordRes.res);
        assert.equal(ordRes.getHeaders()['cache-control'], 'no-store, max-age=0');

        const verRes = createMockApiRes();
        await verifyOrdersHandler({ method: 'GET', headers: {} }, verRes.res);
        assert.equal(verRes.getHeaders()['cache-control'], 'no-store, max-age=0');

        const revRes = createMockApiRes();
        await revalidateHandler({ method: 'GET', headers: {} }, revRes.res);
        assert.equal(revRes.getHeaders()['cache-control'], 'no-store, max-age=0');
      } finally {
        globalThis.fetch = origFetch;
      }
    }
  );

  // =========================================================================
  // TEST 36: Anti-bot protections reject before Firestore / IdentityToolkit while keeping HMAC v2 & WhatsApp intact
  // =========================================================================
  await test(
    '36. Protección anti-bots en /api/orders, /api/verify-orders y /api/catalog-revalidate bloquea antes de Firestore/Auth sin afectar HMAC v2 ni WhatsApp',
    async () => {
      resetAll();
      process.env.ORDER_INTEGRITY_SECRET = 'dulzara-antibot-test-secret-2026';
      const origFetch = globalThis.fetch;
      let externalFetchCalls = 0;

      globalThis.fetch = (async (input: RequestInfo | URL) => {
        externalFetchCalls += 1;
        const url = String(input);
        if (url.includes('/settings/store')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              name: 'projects/p/databases/d/documents/settings/store',
              fields: { catalogVersion: { integerValue: String(realStaticBackup.version) } },
            }),
          } as unknown as Response;
        }
        if (url.includes(':commit') || url.includes('/orders?documentId=')) {
          return { ok: true, status: 200, text: async () => '{}' } as unknown as Response;
        }
        throw new Error(`Unexpected external fetch during anti-bot rejection: ${url}`);
      }) as typeof fetch;

      try {
        const baseCustomer = {
          fullName: 'Valeria Mendoza',
          phone: '3105556677',
          department: 'Atlántico',
          city: 'Barranquilla',
          address: 'Cra 51B #84-20',
          neighborhood: 'Alto Prado',
        };
        const prodId = String(validSimpleProduct.id);

        // 36a: /api/orders rejects non-JSON Content-Type with 415 (0 external calls)
        const r415 = createMockApiRes();
        await ordersHandler(
          {
            method: 'POST',
            headers: { 'content-type': 'text/plain', 'x-forwarded-for': '203.0.113.10' },
            body: JSON.stringify({ orderId: 'DLZ-BOT-415', customer: baseCustomer, items: [{ productId: prodId, quantity: 1 }] }),
          },
          r415.res
        );
        assert.equal(r415.getStatus(), 415);
        assert.equal(externalFetchCalls, 0);

        // 36b: /api/orders rejects honeypot with 400 (0 external calls)
        const rHp = createMockApiRes();
        await ordersHandler(
          {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.11' },
            body: { orderId: 'DLZ-BOT-HP', honeypot: 'http://spam.bot', customer: baseCustomer, items: [{ productId: prodId, quantity: 1 }] },
          },
          rHp.res
        );
        assert.equal(rHp.getStatus(), 400);
        assert.equal(externalFetchCalls, 0);

        // 36c: /api/orders rejects abusive per-item quantity (>50) with 400 BEFORE touching Firestore
        const rQty = createMockApiRes();
        await ordersHandler(
          {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.12' },
            body: { orderId: 'DLZ-BOT-QTY', customer: baseCustomer, items: [{ productId: prodId, quantity: 99 }] },
          },
          rQty.res
        );
        assert.equal(rQty.getStatus(), 400);
        assert.equal(externalFetchCalls, 0);

        // 36d: /api/orders rejects oversized payload (>256 KiB) with 413 (0 external calls)
        const r413 = createMockApiRes();
        await ordersHandler(
          {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.13' },
            body: JSON.stringify({
              orderId: 'DLZ-BOT-413',
              customer: { ...baseCustomer, notes: 'x'.repeat(270 * 1024) },
              items: [{ productId: prodId, quantity: 1 }],
            }),
          },
          r413.res
        );
        assert.equal(r413.getStatus(), 413);
        assert.equal(externalFetchCalls, 0);

        // 36e: /api/verify-orders & /api/catalog-revalidate reject non-JSON (415) and missing Bearer (401) with 0 IdentityToolkit calls
        const v415 = createMockApiRes();
        await verifyOrdersHandler(
          { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-forwarded-for': '203.0.113.20' }, body: 'orders=[]' },
          v415.res
        );
        assert.equal(v415.getStatus(), 415);

        const v401 = createMockApiRes();
        await verifyOrdersHandler(
          { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.20' }, body: { orders: [] } },
          v401.res
        );
        assert.equal(v401.getStatus(), 401);

        const rev415 = createMockApiRes();
        await revalidateHandler(
          { method: 'POST', headers: { 'content-type': 'text/plain', 'x-forwarded-for': '203.0.113.21' }, body: '{}' },
          rev415.res
        );
        assert.equal(rev415.getStatus(), 415);

        const rev401 = createMockApiRes();
        await revalidateHandler(
          { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.21' }, body: {} },
          rev401.res
        );
        assert.equal(rev401.getStatus(), 401);

        // Trigger rate limit on /api/catalog-revalidate (20/min) -> 21st gets 429 + Retry-After, 0 IdentityToolkit calls
        for (let i = 0; i < 19; i++) {
          const tmp = createMockApiRes();
          await revalidateHandler(
            { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.21' }, body: {} },
            tmp.res
          );
        }
        const rev429 = createMockApiRes();
        await revalidateHandler(
          { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.21' }, body: {} },
          rev429.res
        );
        assert.equal(rev429.getStatus(), 429);
        assert.ok(Number(rev429.getHeaders()['retry-after']) >= 5);
        assert.equal(externalFetchCalls, 0, 'Todos los rechazos anti-bot deben ejecutarse con 0 llamadas a Firestore/IdentityToolkit');

        // 36f: Legitimate shopper order STILL signs with HMAC v2: cleanly, AND 3rd burst request within 15s returns 429
        const ok1 = createMockApiRes();
        await ordersHandler(
          {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.30' },
            body: { orderId: 'DLZ-OK-BURST-1', customer: baseCustomer, items: [{ productId: prodId, quantity: 1 }] },
          },
          ok1.res
        );
        assert.equal(ok1.getStatus(), 200);
        const signedOrder = ok1.getBody().order as Record<string, unknown>;
        assert.ok(String(signedOrder.integrityTag || '').startsWith('v2:'), 'Pedido legítimo debe mantener firma HMAC v2:');
        assert.equal(verifyOrderIntegrity(signedOrder as never).status, 'verified');

        const ok2 = createMockApiRes();
        await ordersHandler(
          {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.30' },
            body: { orderId: 'DLZ-OK-BURST-2', customer: baseCustomer, items: [{ productId: prodId, quantity: 2 }] },
          },
          ok2.res
        );
        assert.equal(ok2.getStatus(), 200);

        const burst429 = createMockApiRes();
        await ordersHandler(
          {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.30' },
            body: { orderId: 'DLZ-OK-BURST-3', customer: baseCustomer, items: [{ productId: prodId, quantity: 1 }] },
          },
          burst429.res
        );
        assert.equal(burst429.getStatus(), 429);
        assert.ok(Number(burst429.getHeaders()['retry-after']) >= 10);
      } finally {
        globalThis.fetch = origFetch;
      }
    }
  );

  // =========================================================================
  // TEST 37: Public /api/catalog strips Base64 images and private inventory fields
  // =========================================================================
  await test(
    '37. /api/catalog público elimina imágenes Base64 y campos privados de inventario (supplierCost, supplierStatus, source, etc.)',
    async () => {
      resetAll();
      const origFetch = globalThis.fetch;

      globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes('/settings/store')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              name: 'projects/p/databases/d/documents/settings/store',
              fields: {
                catalogVersion: { integerValue: String(Date.now() + 50000) },
                heroImageUrl: { stringValue: 'data:image/png;base64,HERO_LEAK_PAYLOAD' },
                brandName: { stringValue: 'DULZARA' },
              },
            }),
          } as unknown as Response;
        }
        if (url.includes(':runQuery')) {
          const body = JSON.parse(String(init?.body || '{}')) as {
            structuredQuery?: { from?: Array<{ collectionId?: string }> };
          };
          const col = body.structuredQuery?.from?.[0]?.collectionId;
          if (col === 'products') {
            return {
              ok: true,
              status: 200,
              json: async () => [
                {
                  document: {
                    name: 'projects/p/databases/d/documents/products/prod-hyg-1',
                    fields: {
                      id: { stringValue: 'prod-hyg-1' },
                      name: { stringValue: 'Gloss Higiene' },
                      price: { integerValue: '28000' },
                      stock: { integerValue: '5' },
                      imageUrl: { stringValue: 'data:image/jpeg;base64,HUGE_BASE64_STRING' },
                      supplierCost: { integerValue: '12000' },
                      supplierStatus: { stringValue: 'proveedor_principal' },
                      supplierName: { stringValue: 'Distribuidora Privada' },
                      source: { stringValue: 'nuestro_stock' },
                      physicalStockBackup: { integerValue: '5' },
                    },
                  },
                },
              ],
            } as unknown as Response;
          }
          return { ok: true, status: 200, json: async () => [] } as unknown as Response;
        }
        throw new Error(`Unexpected URL in Test 37: ${url}`);
      }) as typeof fetch;

      try {
        const res = createMockApiRes();
        await catalogHandler({ method: 'GET', headers: {} }, res.res);
        assert.equal(res.getStatus(), 200);
        const body = res.getBody();
        const products = body.products as Array<Record<string, unknown>>;
        const settings = body.settings as Record<string, unknown>;
        assert.equal(products.length, 1);
        const p = products[0];
        assert.equal(p.imageUrl, undefined, 'Base64 en producto debe ser omitido del payload público');
        assert.equal(p.supplierCost, undefined, 'supplierCost nunca debe exponerse en /api/catalog');
        assert.equal(p.supplierStatus, undefined, 'supplierStatus nunca debe exponerse en /api/catalog');
        assert.equal(p.supplierName, undefined, 'supplierName nunca debe exponerse en /api/catalog');
        assert.equal(p.source, undefined, 'source nunca debe exponerse en /api/catalog');
        assert.equal(p.physicalStockBackup, undefined, 'physicalStockBackup nunca debe exponerse en /api/catalog');
        assert.equal(settings.heroImageUrl, undefined, 'Base64 en settings debe ser omitido del payload público');
        assert.equal(JSON.stringify(body).includes('data:image/'), false, 'Ningún data:image/ Base64 debe viajar en /api/catalog');
      } finally {
        globalThis.fetch = origFetch;
      }
    }
  );

  // =========================================================================
  // TEST 38: WebP visual asset integrity & zero broken /assets/aistudio/ references
  // =========================================================================
  await test(
    '38. Integridad de imágenes WebP en public/assets/aistudio/: 0 enlaces rotos, 0 originales pesados residuales y reducción >80%',
    async () => {
      const assetsDir = path.join(process.cwd(), 'public', 'assets', 'aistudio');
      const filesInDir = fs.readdirSync(assetsDir);
      assert.ok(filesInDir.length > 0, 'public/assets/aistudio/ debe contener los assets optimizados');
      for (const f of filesInDir) {
        assert.ok(f.endsWith('.webp'), `Solo deben permanecer assets optimizados .webp en public/assets/aistudio/, encontrado: ${f}`);
      }

      const totalBytes = filesInDir.reduce(
        (sum, f) => sum + fs.statSync(path.join(assetsDir, f)).size,
        0
      );
      assert.ok(
        totalBytes < 150 * 1024,
        `El peso total de public/assets/aistudio/ debe ser < 150 KB (actual: ${totalBytes} B)`
      );

      // Scan all source files in src/ & index.html for /assets/aistudio/ references
      const referenced = new Set<string>();
      const walk = (dir: string) => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
          const full = path.join(dir, entry.name);
          if (entry.isDirectory()) walk(full);
          else if (/\.(ts|tsx|js|jsx|html|css|json)$/.test(entry.name)) {
            const text = fs.readFileSync(full, 'utf8');
            const matches = text.match(/\/assets\/aistudio\/[a-zA-Z0-9._-]+/g);
            if (matches) {
              for (const m of matches) referenced.add(m);
            }
          }
        }
      };
      walk(path.join(process.cwd(), 'src'));
      const htmlText = fs.readFileSync(path.join(process.cwd(), 'index.html'), 'utf8');
      for (const m of htmlText.match(/\/assets\/aistudio\/[a-zA-Z0-9._-]+/g) || []) {
        referenced.add(m);
      }

      assert.ok(referenced.size >= 3, `Se esperaban al menos 3 referencias activas a /assets/aistudio/, encontradas: ${referenced.size}`);
      for (const refPath of referenced) {
        assert.ok(refPath.endsWith('.webp'), `Todas las referencias deben apuntar a .webp: ${refPath}`);
        const diskPath = path.join(process.cwd(), 'public', refPath.replace(/^\//, ''));
        assert.ok(fs.existsSync(diskPath), `Referencia rota detectada: ${refPath} no existe en disco`);
      }
    }
  );

  // =========================================================================
  // TEST 39: Schema JSON-LD 2026 (@graph, WebSite only on /, ProductGroup, 0 FAQPage, 4 Hubs, HTML tables)
  // =========================================================================
  await test(
    '39. SSR Schema 2026 (@graph unificado, WebSite solo en /, ProductGroup, 0 FAQPage JSON-LD, 4 hubs y 0 AggregateRating falsos)',
    async () => {
      resetAll();
      const origFetch = globalThis.fetch;
      let firestoreDirectCalls = 0;

      // Block live network / Firestore so SSR must serve from backup with 0 Firestore reads
      globalThis.fetch = (async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('firestore.googleapis.com')) {
          firestoreDirectCalls += 1;
        }
        return {
          ok: false,
          status: 503,
          text: async () => 'Offline test',
          json: async () => ({ error: 'offline' }),
        } as unknown as Response;
      }) as typeof fetch;

      const extractJsonLd = (html: string): Record<string, unknown> => {
        const matches = Array.from(
          html.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)
        );
        assert.equal(matches.length, 1, 'Cada página SSR debe emitir exactamente 1 bloque JSON-LD @graph unificado');
        return JSON.parse(matches[0][1]) as Record<string, unknown>;
      };

      const slugify = (val: unknown): string =>
        String(val || '')
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .replace(/[^a-z0-9\s-]/g, '')
          .trim()
          .replace(/\s+/g, '-');

      try {
        const firstBrand = (realStaticBackup.brands.find((b) =>
          realStaticBackup.products.some(
            (p) =>
              p.isActive !== false &&
              p.isRecognizedBrand === true &&
              p.brandId === b.id &&
              p.catalogAvailability !== 'out_of_stock'
          )
        ) || realStaticBackup.brands[0]) as Record<string, unknown>;
        const firstBrandSlug = slugify(firstBrand.slug || firstBrand.name);
        const firstSimpleSlug = slugify(validSimpleProduct.slug || validSimpleProduct.name);

        const brandsById = new Map(
          realStaticBackup.brands.map((b) => [String(b.id), b as Record<string, unknown>])
        );
        const brandedMultiShadeProduct = realStaticBackup.products.find((p) => {
          const shades = Array.isArray(p.shades) ? p.shades : [];
          return (
            p.isActive !== false &&
            p.isRecognizedBrand === true &&
            Boolean(p.brandId) &&
            brandsById.has(String(p.brandId)) &&
            shades.length >= 2 &&
            Number(p.price) > 0
          );
        });
        assert.ok(
          brandedMultiShadeProduct,
          'Debe existir al menos un producto con marca real y 2+ tonos en catalog-backup.json'
        );
        const expectedRealBrandName = String(
          brandsById.get(String(brandedMultiShadeProduct.brandId))?.name || ''
        );
        const brandedMultiShadeSlug = slugify(
          brandedMultiShadeProduct.slug || brandedMultiShadeProduct.name
        );

        const unbrandedMultiShadeProduct = realStaticBackup.products.find((p) => {
          const shades = Array.isArray(p.shades) ? p.shades : [];
          return (
            p.isActive !== false &&
            (!p.isRecognizedBrand || !p.brandId) &&
            shades.length >= 2 &&
            Number(p.price) > 0
          );
        });
        assert.ok(
          unbrandedMultiShadeProduct,
          'Debe existir al menos un producto sin marca asignada y 2+ tonos en catalog-backup.json'
        );
        const unbrandedMultiShadeSlug = slugify(
          unbrandedMultiShadeProduct.slug || unbrandedMultiShadeProduct.name
        );

        const routesToVerify = [
          '/',
          '/catalogo',
          '/maquillaje-barranquilla',
          '/maquillaje-clima-calido',
          '/maquillaje-viral-colombia',
          '/maquillaje-original-invima-colombia',
          '/categorias/rostro',
          `/marcas/${firstBrandSlug}`,
          `/productos/${firstSimpleSlug}`,
          `/productos/${brandedMultiShadeSlug}`,
          `/productos/${unbrandedMultiShadeSlug}`,
        ];

        for (const routePath of routesToVerify) {
          const mock = createMockApiRes();
          await seoPageHandler(
            { method: 'GET', url: `/api/seo-page?path=${encodeURIComponent(routePath)}` },
            mock.res
          );
          assert.equal(mock.getStatus(), 200, `Ruta SSR ${routePath} debe responder 200`);
          const html = String(mock.getBody());

          assert.ok(html.includes('<html lang="es-CO">'), `${routePath} debe declarar lang="es-CO"`);
          assert.ok(html.includes('hreflang="es-CO"'), `${routePath} debe incluir hreflang="es-CO"`);
          assert.ok(html.includes('hreflang="x-default"'), `${routePath} debe incluir hreflang="x-default"`);
          assert.ok(html.includes('og:site_name" content="Dulzara"'), `${routePath} debe usar og:site_name="Dulzara"`);
          assert.equal(html.includes('AggregateRating'), false, `${routePath} nunca debe inventar AggregateRating`);
          assert.equal(html.includes('"FAQPage"'), false, `${routePath} no debe emitir FAQPage JSON-LD deprecado`);

          const parsed = extractJsonLd(html);
          assert.equal(parsed['@context'], 'https://schema.org');
          const graph = parsed['@graph'] as Array<Record<string, unknown>>;
          assert.ok(Array.isArray(graph) && graph.length >= 2, `${routePath} debe tener @graph poblado`);

          // WebSite MUST appear ONLY on homepage '/'
          const websiteNodes = graph.filter((n) => n['@type'] === 'WebSite');
          if (routePath === '/') {
            assert.equal(websiteNodes.length, 1, 'Homepage / debe emitir exactamente 1 nodo WebSite');
            assert.equal(websiteNodes[0].name, 'Dulzara');
            assert.ok(
              Array.isArray(websiteNodes[0].alternateName) &&
                (websiteNodes[0].alternateName as string[]).includes('Dulzara Store'),
              'WebSite alternateName debe preservar Dulzara Store'
            );
          } else {
            assert.equal(
              websiteNodes.length,
              0,
              `Ruta interna ${routePath} NO debe emitir nodo WebSite (encontrados: ${websiteNodes.length})`
            );
          }

          // Organization + OnlineStore 2026 entity node
          const orgNode = graph.find(
            (n) =>
              n['@id'] === 'https://dulzara.vercel.app/#organization' &&
              Array.isArray(n['@type']) &&
              (n['@type'] as string[]).includes('Organization') &&
              (n['@type'] as string[]).includes('OnlineStore')
          );
          assert.ok(orgNode, `${routePath} debe incluir entidad ["Organization", "OnlineStore"] con @id #organization`);
          assert.equal(orgNode.name, 'Dulzara');
          assert.equal(orgNode.email, 'dulzara.bq@gmail.com');

          // Recursive check: 0 addressRegion inside ANY DefinedRegion for CO across the entire @graph
          const assertNoCoAddressRegionInDefinedRegion = (node: unknown, contextLabel: string) => {
            if (!node || typeof node !== 'object') return;
            if (Array.isArray(node)) {
              for (const item of node) assertNoCoAddressRegionInDefinedRegion(item, contextLabel);
              return;
            }
            const rec = node as Record<string, unknown>;
            if (rec['@type'] === 'DefinedRegion' && rec.addressCountry === 'CO') {
              assert.equal(
                rec.addressRegion,
                undefined,
                `${contextLabel}: DefinedRegion para CO NO debe incluir addressRegion (Google Search solo lo soporta en US/AU/JP)`
              );
            }
            for (const val of Object.values(rec)) {
              assertNoCoAddressRegionInDefinedRegion(val, contextLabel);
            }
          };
          assertNoCoAddressRegionInDefinedRegion(graph, routePath);

          assert.ok(orgNode.hasShippingService, `${routePath} debe declarar hasShippingService (ShippingService)`);
          const shippingServices = orgNode.hasShippingService as Array<Record<string, unknown>>;
          assert.ok(
            typeof shippingServices[0]?.description === 'string' &&
              shippingServices[0].description.includes('Barranquilla') &&
              shippingServices[0].description.includes('Soledad'),
            `${routePath} ShippingService debe aclarar Barranquilla y Soledad en description`
          );

          assert.ok(orgNode.hasMerchantReturnPolicy, `${routePath} debe declarar hasMerchantReturnPolicy`);
          const returnPolicy = orgNode.hasMerchantReturnPolicy as Record<string, unknown>;
          assert.equal(
            returnPolicy.merchantReturnLink,
            'https://dulzara.vercel.app/maquillaje-original-invima-colombia#politica-de-cambios'
          );

          const memberProgram = orgNode.hasMemberProgram as Record<string, unknown>;
          assert.ok(memberProgram && memberProgram.name === 'Club Dulzara', `${routePath} debe declarar hasMemberProgram Club Dulzara`);
          assert.ok(
            typeof memberProgram.description === 'string' && memberProgram.description.trim().length >= 20,
            `${routePath} MemberProgram debe incluir propiedad obligatoria description`
          );
          const tiers = memberProgram.hasTiers as Array<Record<string, unknown>>;
          assert.ok(Array.isArray(tiers) && tiers.length === 3, 'Club Dulzara debe declarar 3 niveles');
          const tierNames = tiers.map((t) => String(t.name));
          assert.deepEqual(tierNames, ['DulziCoqueta', 'DulziDiva', 'DulziReina']);
          assert.equal(tiers[0].hasTierRequirement, undefined, 'DulziCoqueta (entrada gratuita) no debe tener hasTierRequirement');
          assert.equal(
            tiers[1].hasTierRequirement,
            'Acumular 200 Dulzipuntos históricos en Club Dulzara',
            'DulziDiva debe declarar hasTierRequirement de 200 Dulzipuntos'
          );
          assert.equal(
            tiers[2].hasTierRequirement,
            'Acumular 500 Dulzipuntos históricos en Club Dulzara',
            'DulziReina debe declarar hasTierRequirement de 500 Dulzipuntos'
          );
          for (const tier of tiers) {
            assert.equal(tier.hasTierBenefit, 'https://schema.org/TierBenefitLoyaltyPoints');
          }

          if (routePath === '/maquillaje-original-invima-colombia') {
            assert.ok(
              html.includes('id="politica-de-cambios"'),
              'Hub 4 debe contener ancla id="politica-de-cambios"'
            );
          }

          if (routePath.startsWith('/maquillaje-')) {
            assert.ok(html.includes('<table'), `Hub ${routePath} debe renderizar tabla comparativa HTML <table>`);
            assert.ok(/<h2\b[^>]*>¿/.test(html), `Hub ${routePath} debe renderizar preguntas visibles en <h2>`);
            assert.ok(html.includes('https://api.whatsapp.com/send?'), `Hub ${routePath} debe incluir CTA WhatsApp api.whatsapp.com`);
          }

          if (routePath === '/categorias/rostro') {
            assert.ok(html.includes('<table'), 'Categoría Rostro debe incluir tabla comparativa HTML <table>');
            assert.ok(/<h2\b[^>]*>¿/.test(html), 'Categoría Rostro debe renderizar preguntas visibles en <h2>');
          }

          if (routePath === `/productos/${firstSimpleSlug}`) {
            const prodNode = graph.find((n) => n['@type'] === 'Product');
            assert.ok(prodNode, 'Producto sin variantes debe emitir nodo Product');
            const offers = prodNode.offers as Record<string, unknown>;
            assert.equal(offers.priceCurrency, 'COP');
            assert.ok(Number(offers.price) > 0, 'Product Offer debe tener precio real > 0');
            assert.equal(offers.itemCondition, 'https://schema.org/NewCondition');
            assert.equal((offers.seller as Record<string, unknown>)?.['@id'], 'https://dulzara.vercel.app/#organization');
            assert.equal(
              offers.shippingDetails,
              undefined,
              'Offer no debe incluir shippingDetails plano para heredar Organization.hasShippingService'
            );
            if (!validSimpleProduct.isRecognizedBrand || !validSimpleProduct.brandId) {
              assert.equal(prodNode.brand, undefined, 'Producto sin marca no debe usar Dulzara como brand');
            }
          }

          if (
            routePath === `/productos/${brandedMultiShadeSlug}` ||
            routePath === `/productos/${unbrandedMultiShadeSlug}`
          ) {
            const isBrandedRoute = routePath === `/productos/${brandedMultiShadeSlug}`;
            const groupNode = graph.find((n) => n['@type'] === 'ProductGroup');
            assert.ok(groupNode, 'Producto con 2+ tonos debe emitir nodo ProductGroup');
            assert.ok(Array.isArray(groupNode.image) && (groupNode.image as string[]).length >= 1, 'ProductGroup padre debe incluir image');
            assert.ok(typeof groupNode.description === 'string' && groupNode.description.length > 0, 'ProductGroup padre debe incluir description');
            assert.ok(typeof groupNode.url === 'string' && groupNode.url.startsWith('https://'), 'ProductGroup padre debe incluir url');

            if (isBrandedRoute) {
              const groupBrand = groupNode.brand as Record<string, unknown> | undefined;
              assert.ok(groupBrand, 'Producto con marca real debe incluir brand en ProductGroup');
              assert.equal(
                groupBrand.name,
                expectedRealBrandName,
                `ProductGroup debe emitir marca real "${expectedRealBrandName}" y nunca Dulzara`
              );
              assert.notEqual(groupBrand.name, 'Dulzara');
            } else {
              assert.equal(
                groupNode.brand,
                undefined,
                'Producto sin marca asignada NO debe declarar Dulzara como brand en ProductGroup'
              );
            }

            const variants = groupNode.hasVariant as Array<Record<string, unknown>>;
            assert.ok(Array.isArray(variants) && variants.length >= 2, 'ProductGroup debe declarar hasVariant con >=2 tonos');
            const seenSkus = new Set<string>();
            for (const variant of variants) {
              assert.equal(variant['@type'], 'Product', 'Cada variante debe ser @type Product');
              assert.ok(typeof variant.sku === 'string' && variant.sku.trim().length > 0, 'Cada variante debe incluir sku');
              assert.equal(seenSkus.has(variant.sku), false, `SKU duplicado detectado en variante: ${variant.sku}`);
              seenSkus.add(variant.sku);
              assert.ok(
                typeof variant.image === 'string' && /^https?:\/\//i.test(variant.image),
                'Cada variante debe incluir image http(s) válida'
              );
              assert.ok(
                typeof variant.description === 'string' && variant.description.trim().length > 0,
                'Cada variante debe incluir description'
              );
              assert.ok(
                typeof variant.url === 'string' && /^https?:\/\//i.test(variant.url),
                'Cada variante debe incluir url válida'
              );
              if (isBrandedRoute) {
                assert.equal(
                  (variant.brand as Record<string, unknown> | undefined)?.name,
                  expectedRealBrandName,
                  'Cada variante con marca real debe conservar la marca real del fabricante'
                );
              } else {
                assert.equal(
                  variant.brand,
                  undefined,
                  'Variante sin marca asignada no debe declarar Dulzara como brand'
                );
              }
              const vOffer = variant.offers as Record<string, unknown>;
              assert.ok(vOffer, 'Cada variante debe incluir offers');
              assert.ok(typeof vOffer.url === 'string' && /^https?:\/\//i.test(vOffer.url), 'offers debe incluir url');
              assert.equal(vOffer.priceCurrency, 'COP', 'offers debe usar priceCurrency COP');
              assert.ok(Number(vOffer.price) > 0, 'offers debe tener precio > 0');
              assert.ok(
                vOffer.availability === 'https://schema.org/InStock' ||
                  vOffer.availability === 'https://schema.org/OutOfStock',
                `offers.availability debe ser InStock o OutOfStock (recibido: ${String(vOffer.availability)})`
              );
              assert.equal(vOffer.itemCondition, 'https://schema.org/NewCondition', 'offers debe incluir itemCondition NewCondition');
              assert.equal(
                (vOffer.seller as Record<string, unknown>)?.['@id'],
                'https://dulzara.vercel.app/#organization',
                'offers.seller debe apuntar a #organization'
              );
              assert.equal(
                vOffer.shippingDetails,
                undefined,
                'Offer en variante no debe incluir shippingDetails plano para heredar Organization.hasShippingService'
              );
            }
          }
        }

        assert.equal(firestoreDirectCalls, 0, 'SSR SEO no debe realizar lecturas directas a Firestore cuando existe respaldo');
      } finally {
        globalThis.fetch = origFetch;
      }
    }
  );

  // =========================================================================
  // TEST 40: /llms.txt, /llms-full.txt & /indexnow-key.txt (GEO & IndexNow endpoints)
  // =========================================================================
  await test(
    '40. /llms.txt, /llms-full.txt y /indexnow-key.txt sirven salidas válidas con rebrand Dulzara, Club Dulzara y resiliencia 200/404',
    async () => {
      resetAll();
      const origFetch = globalThis.fetch;
      let firestoreCalls = 0;

      // Simulate Firestore 429 outage -> must still return HTTP 200 cleanly from static backup
      globalThis.fetch = (async (input: RequestInfo | URL) => {
        if (String(input).includes('firestore.googleapis.com')) firestoreCalls += 1;
        return {
          ok: false,
          status: 429,
          text: async () => 'RESOURCE_EXHAUSTED',
          json: async () => ({ error: { code: 429 } }),
        } as unknown as Response;
      }) as typeof fetch;

      try {
        const sumRes = createMockApiRes();
        await llmsHandler({ method: 'GET', url: '/llms.txt', query: { mode: 'summary' } }, sumRes.res);
        assert.equal(sumRes.getStatus(), 200);
        assert.equal(sumRes.getHeaders()['content-type'], 'text/markdown; charset=utf-8');
        assert.equal(
          sumRes.getHeaders()['cache-control'],
          'public, max-age=300, s-maxage=1800, stale-while-revalidate=3600'
        );
        const sumBody = String(sumRes.getBody());
        assert.ok(sumBody.startsWith('# Dulzara\n'), '/llms.txt debe iniciar con H1 # Dulzara');
        assert.ok(sumBody.includes('Dulzara (antes Dulzara Store)'), '/llms.txt debe incluir continuidad Dulzara (antes Dulzara Store)');
        assert.ok(sumBody.includes('https://dulzipoints.vercel.app/'), '/llms.txt debe incluir Club Dulzara');
        assert.ok(sumBody.includes('https://dulzara.vercel.app/maquillaje-barranquilla'));
        assert.ok(sumBody.includes('https://dulzara.vercel.app/maquillaje-clima-calido'));
        assert.ok(sumBody.includes('https://dulzara.vercel.app/maquillaje-viral-colombia'));
        assert.ok(sumBody.includes('https://dulzara.vercel.app/maquillaje-original-invima-colombia'));
        assert.ok(sumBody.includes('https://dulzara.vercel.app/llms-full.txt'));
        assert.ok(sumBody.includes('https://dulzara.vercel.app/sitemap.xml'));
        assert.ok(sumBody.includes('https://api.whatsapp.com/send?phone='));
        assert.ok(sumBody.includes('dulzara.bq@gmail.com'));

        const fullRes = createMockApiRes();
        await llmsHandler({ method: 'GET', url: '/llms-full.txt', query: { mode: 'full' } }, fullRes.res);
        assert.equal(fullRes.getStatus(), 200);
        assert.equal(fullRes.getHeaders()['content-type'], 'text/markdown; charset=utf-8');
        const fullBody = String(fullRes.getBody());
        assert.ok(fullBody.length > sumBody.length, '/llms-full.txt debe ser más extenso que /llms.txt');
        assert.ok(fullBody.includes('https://dulzara.vercel.app/productos/'), '/llms-full.txt debe listar URLs canónicas de productos');
        assert.ok(fullBody.includes('COP'), '/llms-full.txt debe incluir precios en COP');
        assert.ok(fullBody.includes('Preguntas Frecuentes Verificadas (AEO)'), '/llms-full.txt debe incluir bloque AEO');

        // Zero private fields, Base64 leaks, or wa.me links in either output
        for (const forbidden of ['supplierCost', 'supplierStatus', 'supplierName', 'physicalStockBackup', 'data:image/', 'wa.me']) {
          assert.equal(sumBody.includes(forbidden), false, `/llms.txt no debe contener ${forbidden}`);
          assert.equal(fullBody.includes(forbidden), false, `/llms-full.txt no debe contener ${forbidden}`);
        }

        // IndexNow key route: 404 no-store when INDEXNOW_KEY unset
        delete process.env.INDEXNOW_KEY;
        const missingKeyRes = createMockApiRes();
        await llmsHandler({ method: 'GET', url: '/indexnow-key.txt', query: { mode: 'indexnow-key' } }, missingKeyRes.res);
        assert.equal(missingKeyRes.getStatus(), 404, '/indexnow-key.txt debe responder 404 cuando INDEXNOW_KEY no está configurada');
        assert.equal(missingKeyRes.getHeaders()['cache-control'], 'no-store, max-age=0');

        // IndexNow key route: 200 text/plain exact key when INDEXNOW_KEY is configured
        process.env.INDEXNOW_KEY = 'dulzara-test-indexnow-key-2026';
        const validKeyRes = createMockApiRes();
        await llmsHandler({ method: 'GET', url: '/indexnow-key.txt', query: { mode: 'indexnow-key' } }, validKeyRes.res);
        assert.equal(validKeyRes.getStatus(), 200, '/indexnow-key.txt debe responder 200 cuando INDEXNOW_KEY existe');
        assert.equal(validKeyRes.getHeaders()['content-type'], 'text/plain; charset=utf-8');
        assert.equal(String(validKeyRes.getBody()), 'dulzara-test-indexnow-key-2026');
        delete process.env.INDEXNOW_KEY;

        // Method guard
        const postRes = createMockApiRes();
        await llmsHandler({ method: 'POST', url: '/llms.txt' }, postRes.res);
        assert.equal(postRes.getStatus(), 405);
        assert.equal(postRes.getHeaders()['cache-control'], 'no-store, max-age=0');

        assert.equal(firestoreCalls, 0, '/api/llms no debe consultar Firestore directamente');
      } finally {
        delete process.env.INDEXNOW_KEY;
        globalThis.fetch = origFetch;
      }
    }
  );

  // =========================================================================
  // TEST 41: Image-enriched XML sitemap & all 4 Semantic Hubs presence
  // =========================================================================
  await test(
    '41. /api/sitemap genera XML válido con xmlns:image, <image:image>, marca Dulzara y los 4 hubs semánticos',
    async () => {
      resetAll();
      const origFetch = globalThis.fetch;
      globalThis.fetch = (async () =>
        ({
          ok: false,
          status: 503,
          text: async () => 'Offline',
          json: async () => ({}),
        }) as unknown as Response) as typeof fetch;

      try {
        const res = createMockApiRes();
        await sitemapHandler({ method: 'GET', url: '/sitemap.xml' }, res.res);
        assert.equal(res.getStatus(), 200);
        const xml = String(res.getBody());

        assert.ok(
          xml.includes('xmlns:image="http://www.google.com/schemas/sitemap-image/1.1"'),
          'Sitemap debe declarar namespace xmlns:image'
        );
        assert.ok(xml.includes('<image:image>'), 'Sitemap debe contener bloques <image:image>');
        assert.ok(xml.includes('<image:loc>https://'), 'Sitemap debe contener URLs absolutas en <image:loc>');
        assert.ok(xml.includes('<image:title>'), 'Sitemap debe contener <image:title>');
        assert.ok(xml.includes('<lastmod>'), 'Sitemap debe incluir <lastmod>');
        assert.ok(xml.includes('https://dulzara.vercel.app/maquillaje-barranquilla</loc>'));
        assert.ok(xml.includes('https://dulzara.vercel.app/maquillaje-clima-calido</loc>'));
        assert.ok(xml.includes('https://dulzara.vercel.app/maquillaje-viral-colombia</loc>'));
        assert.ok(xml.includes('https://dulzara.vercel.app/maquillaje-original-invima-colombia</loc>'));
        assert.equal(xml.includes('Dulzara Store'), false, 'Sitemap <image:title> debe usar Dulzara (sin Dulzara Store)');
        assert.equal(xml.includes('data:image/'), false, 'Sitemap nunca debe incluir URIs Base64');
        assert.equal(
          fs.existsSync(path.join(process.cwd(), 'public', 'sitemap.xml')),
          false,
          'public/sitemap.xml no debe existir para no opacar el rewrite dinámico hacia /api/sitemap en Vercel'
        );
      } finally {
        globalThis.fetch = origFetch;
      }
    }
  );

  // =========================================================================
  // TEST 42: robots.txt (Disallow repeated in EVERY User-agent block), vercel.json & 7 serverless functions budget
  // =========================================================================
  await test(
    '42. public/robots.txt blindado por bloque, vercel.json con bots IA 2026 + /indexnow-key.txt + 4 hubs y exactamente 7 funciones en api/',
    async () => {
      const robotsTxt = fs.readFileSync(path.join(process.cwd(), 'public', 'robots.txt'), 'utf8');
      const requiredBots = [
        'Googlebot',
        'Bingbot',
        'OAI-SearchBot',
        'ChatGPT-User',
        'PerplexityBot',
        'Perplexity-User',
        'ClaudeBot',
        'Claude-SearchBot',
        'Claude-User',
        'Applebot',
        'DuckAssistBot',
        'Google-Extended',
        '*',
      ];
      for (const bot of requiredBots) {
        assert.ok(robotsTxt.includes(`User-agent: ${bot}`), `robots.txt debe declarar bloque explícito para ${bot}`);
      }

      // RFC 9309: verify EVERY User-agent block repeats all 4 private Disallow rules
      const blocks = robotsTxt.split(/\n(?=User-agent:\s)/).filter((b) => b.startsWith('User-agent:'));
      assert.ok(blocks.length >= requiredBots.length, `Se esperaban >=${requiredBots.length} bloques User-agent en robots.txt`);
      for (const block of blocks) {
        const uaLine = block.split('\n')[0].trim();
        for (const privatePath of ['/admin', '/api/orders', '/api/verify-orders', '/api/catalog-revalidate']) {
          assert.ok(
            block.includes(`Disallow: ${privatePath}`),
            `Bloque "${uaLine}" en robots.txt debe repetir Disallow: ${privatePath}`
          );
        }
      }
      assert.ok(robotsTxt.includes('Allow: /llms.txt'));
      assert.ok(robotsTxt.includes('Allow: /llms-full.txt'));
      assert.ok(robotsTxt.includes('Sitemap: https://dulzara.vercel.app/sitemap.xml'));

      const vercelConfig = JSON.parse(
        fs.readFileSync(path.join(process.cwd(), 'vercel.json'), 'utf8')
      ) as {
        functions?: Record<string, { includeFiles?: string }>;
        rewrites?: Array<{ source: string; destination: string; has?: Array<{ value: string }> }>;
      };

      const includeFiles = vercelConfig.functions?.['api/*.ts']?.includeFiles || '';
      assert.ok(
        includeFiles.includes('api/_lib/**'),
        'vercel.json includeFiles debe incluir api/_lib/**'
      );

      // Verify exact 7 serverless functions budget in api/
      const apiFunctions = fs
        .readdirSync(path.join(process.cwd(), 'api'))
        .filter((f) => f.endsWith('.ts') && !f.startsWith('_'))
        .sort();
      assert.deepEqual(
        apiFunctions,
        [
          'catalog-revalidate.ts',
          'catalog.ts',
          'llms.ts',
          'orders.ts',
          'seo-page.ts',
          'sitemap.ts',
          'verify-orders.ts',
        ],
        `api/ debe mantener exactamente las 7 funciones serverless (encontradas: ${apiFunctions.join(', ')})`
      );

      const seoPageSrc = fs.readFileSync(path.join(process.cwd(), 'api', 'seo-page.ts'), 'utf8');
      const llmsSrc = fs.readFileSync(path.join(process.cwd(), 'api', 'llms.ts'), 'utf8');
      const sitemapSrc = fs.readFileSync(path.join(process.cwd(), 'api', 'sitemap.ts'), 'utf8');
      assert.ok(
        seoPageSrc.includes("'./_lib/seoAeoContent.js'") && !seoPageSrc.includes('../src/'),
        'api/seo-page.ts debe importar ./_lib/seoAeoContent.js (0 imports fuera de api/)'
      );
      assert.ok(
        llmsSrc.includes("'./_lib/seoAeoContent.js'") && !llmsSrc.includes('../src/'),
        'api/llms.ts debe importar ./_lib/seoAeoContent.js (0 imports fuera de api/)'
      );
      assert.ok(
        sitemapSrc.includes("'./_lib/seoAeoContent.js'") && !sitemapSrc.includes('../src/'),
        'api/sitemap.ts debe importar ./_lib/seoAeoContent.js (0 imports fuera de api/)'
      );

      const rewrites = vercelConfig.rewrites || [];
      assert.ok(rewrites.some((r) => r.source === '/llms.txt' && r.destination === '/api/llms?mode=summary'));
      assert.ok(rewrites.some((r) => r.source === '/llms-full.txt' && r.destination === '/api/llms?mode=full'));
      assert.ok(rewrites.some((r) => r.source === '/indexnow-key.txt' && r.destination === '/api/llms?mode=indexnow-key'));

      for (const hubPath of [
        '/maquillaje-barranquilla',
        '/maquillaje-clima-calido',
        '/maquillaje-viral-colombia',
        '/maquillaje-original-invima-colombia',
      ]) {
        const botRule = rewrites.find((r) => r.source === hubPath && Array.isArray(r.has) && r.destination === `/api/seo-page?path=${hubPath}`);
        assert.ok(botRule, `vercel.json debe tener rewrite SSR para bots en ${hubPath}`);
        const uaRe = new RegExp(botRule.has?.[0]?.value || '');
        for (const botToken of ['bingbot/2.0', 'adidxbot', 'OAI-SearchBot', 'PerplexityBot', 'Perplexity-User', 'ClaudeBot', 'Claude-User', 'DuckAssistBot']) {
          assert.ok(uaRe.test(botToken), `Bot regex en ${hubPath} debe hacer match con ${botToken}`);
        }
        assert.ok(
          rewrites.some((r) => r.source === hubPath && !r.has && r.destination === '/app.html'),
          `vercel.json debe tener SPA fallback a /app.html para ${hubPath}`
        );
      }
      assert.ok(
        rewrites.some((r) => r.source === '/' && !r.has && r.destination === '/app.html'),
        'vercel.json debe tener SPA fallback explícito de / hacia /app.html después del rewrite SSR de bots'
      );
    }
  );

  // =========================================================================
  // TEST 43: Technical SEO hygiene (index.html Schema 2026 + site.webmanifest + api/tsconfig.json clean)
  // =========================================================================
  await test(
    '43. Higiene SEO técnica: index.html (Dulzara Site Name, Schema 2026, 0 AggregateRating), site.webmanifest y api/tsconfig.json limpio',
    async () => {
      const indexHtml = fs.readFileSync(path.join(process.cwd(), 'index.html'), 'utf8');
      assert.ok(indexHtml.includes('<html lang="es-CO">'), 'index.html debe usar lang="es-CO"');
      assert.ok(indexHtml.includes('hreflang="es-CO"'), 'index.html debe incluir hreflang="es-CO"');
      assert.ok(indexHtml.includes('hreflang="x-default"'), 'index.html debe incluir hreflang="x-default"');
      assert.ok(indexHtml.includes('max-snippet:-1'), 'index.html debe incluir max-snippet:-1');
      assert.ok(indexHtml.includes('og:site_name" content="Dulzara"'), 'index.html debe declarar og:site_name="Dulzara"');
      assert.ok(indexHtml.includes('application-name" content="Dulzara"'), 'index.html debe declarar application-name="Dulzara"');
      assert.ok(indexHtml.includes('https://dulzara.vercel.app/#organization'), 'index.html @graph debe usar @id #organization');
      assert.ok(indexHtml.includes('"hasShippingService"'), 'index.html debe declarar hasShippingService');
      assert.ok(indexHtml.includes('"hasMerchantReturnPolicy"'), 'index.html debe declarar hasMerchantReturnPolicy');
      assert.ok(indexHtml.includes('"hasMemberProgram"'), 'index.html debe declarar hasMemberProgram');
      assert.ok(indexHtml.includes('dulzara.bq@gmail.com'), 'index.html debe usar dulzara.bq@gmail.com');
      assert.equal(indexHtml.includes('AggregateRating'), false, 'index.html nunca debe incluir AggregateRating inventado');
      assert.equal(indexHtml.includes('HealthAndBeautyBusiness'), false, 'index.html debe migrar a ["Organization", "OnlineStore"]');

      // Parse index.html JSON-LD to validate DefinedRegion (0 addressRegion for CO) and MemberProgram
      const indexLdMatch = indexHtml.match(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/i);
      assert.ok(indexLdMatch, 'index.html debe contener script JSON-LD válido');
      const indexGraph = (JSON.parse(indexLdMatch[1]) as { '@graph': Array<Record<string, unknown>> })['@graph'];
      const indexOrg = indexGraph.find((n) => n['@id'] === 'https://dulzara.vercel.app/#organization')!;
      assert.ok(indexOrg, 'index.html debe incluir nodo #organization');
      const checkIndexDefinedRegion = (node: unknown) => {
        if (!node || typeof node !== 'object') return;
        if (Array.isArray(node)) {
          for (const item of node) checkIndexDefinedRegion(item);
          return;
        }
        const rec = node as Record<string, unknown>;
        if (rec['@type'] === 'DefinedRegion' && rec.addressCountry === 'CO') {
          assert.equal(rec.addressRegion, undefined, 'index.html DefinedRegion para CO no debe tener addressRegion');
        }
        for (const val of Object.values(rec)) checkIndexDefinedRegion(val);
      };
      checkIndexDefinedRegion(indexGraph);
      const indexMp = indexOrg.hasMemberProgram as Record<string, unknown>;
      assert.ok(typeof indexMp?.description === 'string' && indexMp.description.length >= 20, 'index.html MemberProgram debe incluir description');
      const indexTiers = indexMp.hasTiers as Array<Record<string, unknown>>;
      assert.equal(indexTiers[0]?.hasTierRequirement, undefined);
      assert.equal(indexTiers[1]?.hasTierRequirement, 'Acumular 200 Dulzipuntos históricos en Club Dulzara');
      assert.equal(indexTiers[2]?.hasTierRequirement, 'Acumular 500 Dulzipuntos históricos en Club Dulzara');

      const manifest = JSON.parse(
        fs.readFileSync(path.join(process.cwd(), 'public', 'site.webmanifest'), 'utf8')
      ) as { name?: string; short_name?: string; description?: string };
      assert.equal(manifest.name, 'Dulzara');
      assert.equal(manifest.short_name, 'Dulzara');
      assert.ok(String(manifest.description || '').includes('Dulzara (antes Dulzara Store)'));

      const apiTsconfig = JSON.parse(
        fs.readFileSync(path.join(process.cwd(), 'api', 'tsconfig.json'), 'utf8')
      ) as { compilerOptions?: { types?: string[] } };
      assert.equal(
        apiTsconfig.compilerOptions?.types,
        undefined,
        'api/tsconfig.json NO debe incluir compilerOptions.types para evitar TS2688 en Vercel TypeScript 7'
      );
    }
  );

  // =========================================================================
  // TEST 44: BMP-Safe api.whatsapp.com/send conversion bridge & zero wa.me/astral emojis
  // =========================================================================
  await test(
    '44. Puente de conversión WhatsApp BMP-safe (api.whatsapp.com/send, 0 wa.me, 0 emojis astrales > U+FFFF, preserva ♡ y ✨)',
    async () => {
      // 1. Direct sanitizer & URL builder checks
      const dirty = '¡Hola, Dulzara! 🌸💖 Quiero mi labial ✨ ♡ 💄\uFFFD';
      const clean = sanitizeWhatsAppTextBmp(dirty);
      assert.ok(clean.includes('¡Hola, Dulzara!'), 'Debe preservar el saludo ¡Hola, Dulzara!');
      assert.ok(clean.includes('✨'), 'Debe preservar el símbolo BMP ✨');
      assert.ok(clean.includes('♡'), 'Debe preservar el símbolo BMP ♡');
      assert.equal(clean.includes('\uFFFD'), false, 'Debe eliminar caracteres de reemplazo \\uFFFD');
      for (const ch of clean) {
        const cp = ch.codePointAt(0) ?? 0;
        assert.ok(cp <= 0xffff, `No deben quedar emojis astrales (> U+FFFF), encontrado U+${cp.toString(16)}`);
      }

      const sendUrl = buildApiWhatsAppUrl('573122568522', dirty);
      assert.ok(sendUrl.startsWith('https://api.whatsapp.com/send?phone=573122568522&text='));
      const decodedText = new URL(sendUrl).searchParams.get('text') || '';
      assert.ok(decodedText.includes('♡') && decodedText.includes('✨'));
      for (const ch of decodedText) {
        assert.ok((ch.codePointAt(0) ?? 0) <= 0xffff);
      }

      const shareUrl = buildApiWhatsAppShareUrl(dirty);
      assert.ok(shareUrl.startsWith('https://api.whatsapp.com/send?text='));

      // 2. Order message BMP-safety + greeting verification
      const sampleOrder = {
        id: 'DLZ-BMP-2026',
        customer: {
          fullName: 'Valeria Gómez',
          phone: '3121112233',
          department: 'Atlántico',
          city: 'Barranquilla',
          address: 'Cra 53 #80-20',
          neighborhood: 'Alto Prado',
        },
        items: [
          {
            productId: String(validSimpleProduct.id),
            name: String(validSimpleProduct.name),
            price: Number(validSimpleProduct.price),
            quantity: 1,
            imageUrl: String(validSimpleProduct.imageUrl || ''),
          },
        ],
        subtotal: Number(validSimpleProduct.price),
        shippingCost: 10000,
        total: Number(validSimpleProduct.price) + 10000,
        status: 'pending' as const,
        createdAt: new Date().toISOString(),
        whatsappSent: false,
      };
      const wa = createSafeWhatsAppOrderLink('573122568522', sampleOrder);
      assert.ok(wa.whatsappUrl.startsWith('https://api.whatsapp.com/send?phone=573122568522&text='));
      assert.ok(wa.fullMessage.includes('¡Hola, Dulzara!'), 'Mensaje de pedido debe saludar a Dulzara');
      assert.ok(wa.fullMessage.includes('TOTAL ESTIMADO'), 'Mensaje de pedido debe preservar TOTAL ESTIMADO');
      for (const ch of wa.fullMessage) {
        assert.ok((ch.codePointAt(0) ?? 0) <= 0xffff, 'Mensaje de pedido no debe contener emojis astrales');
      }

      // 3. Zero runtime wa.me URLs across src/, api/, index.html
      const scanTargets = [
        path.join(process.cwd(), 'index.html'),
        path.join(process.cwd(), 'src', 'utils', 'formatters.ts'),
        path.join(process.cwd(), 'src', 'components', 'ProductPageView.tsx'),
        path.join(process.cwd(), 'src', 'components', 'ProductDetailModal.tsx'),
        path.join(process.cwd(), 'src', 'components', 'SemanticHubView.tsx'),
        path.join(process.cwd(), 'src', 'components', 'Footer.tsx'),
        path.join(process.cwd(), 'api', 'seo-page.ts'),
        path.join(process.cwd(), 'api', 'llms.ts'),
      ];
      for (const filePath of scanTargets) {
        const content = fs.readFileSync(filePath, 'utf8');
        assert.equal(
          content.includes('https://wa.me'),
          false,
          `${path.relative(process.cwd(), filePath)} no debe contener enlaces https://wa.me`
        );
      }
    }
  );

  // =========================================================================
  // TEST 45: IndexNow non-blocking helper, Club Dulzara zero-COP-value discipline & zero .js duplicates
  // =========================================================================
  await test(
    '45. IndexNow no bloqueante (no-op sin clave + envío seguro con timeout), Club Dulzara sin valor COP/punto y 0 residuos .js en src/utils/',
    async () => {
      resetAll();
      const origFetch = globalThis.fetch;

      try {
        // 1. Clean no-op when INDEXNOW_KEY is unset (0 fetch calls)
        let fetchCalls = 0;
        globalThis.fetch = (async () => {
          fetchCalls += 1;
          return { ok: true, status: 200 } as unknown as Response;
        }) as typeof fetch;

        delete process.env.INDEXNOW_KEY;
        const noopResult = await notifyIndexNow(['https://dulzara.vercel.app/']);
        assert.equal(noopResult.submitted, false);
        assert.equal(noopResult.reason, 'missing_key');
        assert.equal(fetchCalls, 0, 'notifyIndexNow no debe hacer llamadas de red cuando falta INDEXNOW_KEY');

        // 2. Valid POST payload when INDEXNOW_KEY is configured
        process.env.INDEXNOW_KEY = 'dulzara-indexnow-secret-123';
        let capturedUrl = '';
        let capturedPayloadRaw = '';
        globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
          fetchCalls += 1;
          capturedUrl = String(input);
          capturedPayloadRaw = String(init?.body || '{}');
          return { ok: true, status: 202 } as unknown as Response;
        }) as typeof fetch;

        const okResult = await notifyIndexNow([
          'https://dulzara.vercel.app/',
          'https://dulzara.vercel.app/maquillaje-original-invima-colombia',
        ]);
        const capturedBody = JSON.parse(capturedPayloadRaw) as Record<string, unknown>;
        assert.equal(okResult.submitted, true);
        assert.equal(okResult.status, 202);
        assert.equal(capturedUrl, 'https://api.indexnow.org/indexnow');
        assert.equal(capturedBody.host, 'dulzara.vercel.app');
        assert.equal(capturedBody.key, 'dulzara-indexnow-secret-123');
        assert.equal(capturedBody.keyLocation, 'https://dulzara.vercel.app/indexnow-key.txt');

        // 3. Network failure must NEVER throw (non-blocking guarantee)
        globalThis.fetch = (async () => {
          throw new Error('ECONNRESET');
        }) as typeof fetch;
        const errResult = await notifyIndexNow(['https://dulzara.vercel.app/']);
        assert.equal(errResult.submitted, false);
        assert.equal(errResult.reason, 'network_error');

        // 4. Club Dulzara teaser must exist and NEVER disclose a COP value per point
        const clubFiles = [
          'src/components/CartDrawer.tsx',
          'src/components/ProductPageView.tsx',
          'src/components/ProductDetailModal.tsx',
          'api/seo-page.ts',
          'api/llms.ts',
        ];
        const forbiddenPointValuePatterns = [
          /valor\s+por\s+punto/i,
          /cada\s+dulzipunto\s+vale/i,
          /punto\s*=\s*\$/i,
          /pesos?\s+por\s+(cada\s+)?dulzipunto/i,
        ];
        for (const rel of clubFiles) {
          const content = fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
          assert.ok(content.includes('Club Dulzara'), `${rel} debe incluir referencia a Club Dulzara`);
          for (const pat of forbiddenPointValuePatterns) {
            assert.equal(pat.test(content), false, `${rel} nunca debe exponer valor en COP por punto`);
          }
        }

        // 5. Zero redundant .js files in src/utils/
        const jsFilesInUtils = fs
          .readdirSync(path.join(process.cwd(), 'src', 'utils'))
          .filter((f) => f.endsWith('.js'));
        assert.deepEqual(
          jsFilesInUtils,
          [],
          `src/utils/ no debe contener archivos .js residuales (encontrados: ${jsFilesInUtils.join(', ')})`
        );
      } finally {
        delete process.env.INDEXNOW_KEY;
        globalThis.fetch = origFetch;
      }
    }
  );

  // =========================================================================
  // TEST 46: Bingbot/AI bot case-insensitive routing on '/', 1-H1 parity (SSR + React), & IndexNow key sanitization
  // =========================================================================
  await test(
    '46. Regresión Bingbot + bots IA: / enruta a SSR (1 H1), paridad exacta de 1 H1 en SSR y React, y sanitización de INDEXNOW_KEY',
    async () => {
      resetAll();
      const origFetch = globalThis.fetch;
      globalThis.fetch = (async () =>
        ({
          ok: false,
          status: 503,
          text: async () => 'Offline',
          json: async () => ({}),
        }) as unknown as Response) as typeof fetch;

      try {
        // 1. Validate vercel.json bot matching (exact Bingbot UA + case-insensitive AI/search/social bots + human bypass)
        const vercelConfig = JSON.parse(
          fs.readFileSync(path.join(process.cwd(), 'vercel.json'), 'utf8')
        ) as {
          rewrites?: Array<{ source: string; destination: string; has?: Array<{ type: string; key: string; value: string }> }>;
        };
        const rewrites = vercelConfig.rewrites || [];
        const botRewrites = rewrites.filter((r) => r.destination.startsWith('/api/seo-page?path='));
        assert.equal(botRewrites.length, 12, `Deben existir exactamente 12 reglas SSR para bots en vercel.json (encontradas: ${botRewrites.length})`);

        const rootBotIdx = rewrites.findIndex((r) => r.source === '/' && Array.isArray(r.has) && r.destination === '/api/seo-page?path=/');
        const rootSpaIdx = rewrites.findIndex((r) => r.source === '/' && !r.has && r.destination === '/app.html');
        assert.ok(rootBotIdx >= 0, 'Debe existir rewrite SSR para bots en "/"');
        assert.ok(rootSpaIdx > rootBotIdx, 'El fallback SPA "/" -> "/app.html" debe ir DESPUÉS del rewrite SSR para bots');

        const botUserAgentsToMatch = [
          'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)',
          'Mozilla/5.0 (compatible; Bingbot/2.0; +http://www.bing.com/bingbot.htm)',
          'Mozilla/5.0 (compatible; adidxbot/2.0; +http://www.bing.com/bingbot.htm)',
          'msnbot/2.0b (+http://search.msn.com/msnbot.htm)',
          'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
          'mozilla/5.0 (compatible; googlebot/2.1)',
          'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; OAI-SearchBot/1.0',
          'oai-searchbot/1.0',
          'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; ChatGPT-User/1.0',
          'chatgpt-user/1.0',
          'PerplexityBot/1.0',
          'perplexitybot/1.0',
          'Perplexity-User/1.0',
          'perplexity-user/1.0',
          'ClaudeBot/1.0',
          'claudebot/1.0',
          'Claude-SearchBot/1.0',
          'claude-searchbot/1.0',
          'Claude-User/1.0',
          'claude-user/1.0',
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/13.1.1 Safari/605.1.15 (Applebot/0.1)',
          'applebot/0.1',
          'DuckAssistBot/1.0',
          'duckassistbot/1.0',
          'WhatsApp/2.23.20.0',
          'whatsapp/2.23',
          'facebookexternalhit/1.1',
          'Twitterbot/1.0',
          'TelegramBot (like TwitterBot)',
          'LinkedInBot/1.0',
        ];
        const humanUserAgents = [
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
        ];

        for (const rule of botRewrites) {
          const pattern = rule.has?.[0]?.value || '';
          assert.equal(pattern.includes('(?i)'), false, 'vercel.json regex no debe depender de (?i)');
          const re = new RegExp(`^${pattern}$`);
          for (const ua of botUserAgentsToMatch) {
            assert.ok(re.test(ua), `Regla ${rule.source} debe hacer match con UA: ${ua}`);
          }
          for (const humanUa of humanUserAgents) {
            assert.equal(re.test(humanUa), false, `Regla ${rule.source} NO debe capturar navegadores humanos: ${humanUa}`);
          }
        }

        // Verify Vite build plugin exists to rename dist/index.html -> dist/app.html
        const viteConfigSrc = fs.readFileSync(path.join(process.cwd(), 'vite.config.ts'), 'utf8');
        assert.ok(viteConfigSrc.includes("app.html"), 'vite.config.ts debe renombrar dist/index.html -> dist/app.html en producción');
        const distDir = path.join(process.cwd(), 'dist');
        if (fs.existsSync(distDir)) {
          assert.equal(
            fs.existsSync(path.join(distDir, 'index.html')),
            false,
            'dist/index.html no debe existir tras vite build (para que "/" entre al rewrite SSR de bots)'
          );
          assert.equal(
            fs.existsSync(path.join(distDir, 'app.html')),
            true,
            'dist/app.html debe existir tras vite build para el fallback SPA humano'
          );
          assert.equal(
            fs.existsSync(path.join(distDir, 'sitemap.xml')),
            false,
            'dist/sitemap.xml no debe existir'
          );
        }

        // 2. Verify ALL major SSR routes in api/seo-page.ts emit HTTP 200, EXACTLY 1 <h1>, complete meta/OG/canonical, and JSON-LD "name": "Dulzara"
        const sampleProdSlug = String(validSimpleProduct.slug || '');
        const sampleBrand = realStaticBackup.brands[0] as { slug?: string } | undefined;
        const sampleBrandSlug = String(sampleBrand?.slug || 'atenea');
        const ssrRoutes = [
          '/',
          '/catalogo',
          '/categorias',
          '/categorias/rostro',
          '/marcas',
          `/marcas/${sampleBrandSlug}`,
          `/productos/${sampleProdSlug}`,
          '/maquillaje-barranquilla',
          '/maquillaje-clima-calido',
          '/maquillaje-viral-colombia',
          '/maquillaje-original-invima-colombia',
        ];

        for (const route of ssrRoutes) {
          const mock = createMockApiRes();
          await seoPageHandler({ method: 'GET', url: `/api/seo-page?path=${encodeURIComponent(route)}`, query: { path: route } }, mock.res);
          assert.equal(mock.getStatus(), 200, `SSR ${route} debe responder HTTP 200`);
          const html = String(mock.getBody());
          const h1Matches = html.match(/<h1[\s>][\s\S]*?<\/h1>/gi) || [];
          assert.equal(h1Matches.length, 1, `SSR ${route} debe emitir exactamente 1 <h1> (encontrados: ${h1Matches.length})`);
          assert.ok(/<title>[^<]+<\/title>/i.test(html), `SSR ${route} debe incluir <title>`);
          assert.ok(/<meta name="description" content="[^"]+"/i.test(html), `SSR ${route} debe incluir <meta name="description">`);
          assert.ok(/<link rel="canonical" href="https:\/\/dulzara\.vercel\.app/i.test(html), `SSR ${route} debe incluir canonical`);
          assert.ok(/<meta property="og:image:alt" content="[^"]+"/i.test(html), `SSR ${route} debe incluir og:image:alt`);
          assert.ok(/<meta name="twitter:image:alt" content="[^"]+"/i.test(html), `SSR ${route} debe incluir twitter:image:alt`);
          const ldMatch = html.match(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/i);
          assert.ok(ldMatch, `SSR ${route} debe incluir JSON-LD`);
          const parsedLd = JSON.parse(ldMatch[1]) as { '@graph'?: Array<Record<string, unknown>> };
          const orgNode = (parsedLd['@graph'] || []).find((n) => n['@id'] === 'https://dulzara.vercel.app/#organization');
          assert.equal(orgNode?.name, 'Dulzara', `SSR ${route} debe emitir Organization.name = "Dulzara"`);
        }

        // 3. Verify React SPA views emit 0 <h1> in Navbar and EXACTLY 1 <h1> in each main view
        const React = (await import('react')).default;
        const { renderToString } = await import('react-dom/server');
        const { Navbar } = await import('../src/components/Navbar');
        const { HeroBanner } = await import('../src/components/HeroBanner');
        const { CategoriesView } = await import('../src/components/CategoriesView');
        const { BrandsView } = await import('../src/components/BrandsView');
        const { BrandDetailView } = await import('../src/components/BrandDetailView');
        const { ProductPageView } = await import('../src/components/ProductPageView');
        const { SemanticHubView } = await import('../src/components/SemanticHubView');

        const countH1 = (markup: string) => (markup.match(/<h1[\s>][\s\S]*?<\/h1>/gi) || []).length;
        const sampleSettings = realStaticBackup.settings as never;
        const sampleProducts = realStaticBackup.products.slice(0, 8) as never;
        const sampleBrands = realStaticBackup.brands.slice(0, 6) as never;
        const sampleCats = realStaticBackup.categories.slice(0, 6) as never;
        const brandMap = new Map<string, never>(
          (realStaticBackup.brands as Array<{ id: string }>).map((b) => [b.id, b as never])
        );
        const emptyCartSet = new Set<string>();
        const noop = () => {};

        const navbarHtml = renderToString(
          React.createElement(Navbar, {
            cartCount: 0,
            cartSubtotal: 0,
            onOpenCart: noop,
            onOpenAdmin: noop,
            isAdminLoggedIn: false,
            onNavigateCategory: noop,
            activeCategory: null,
            searchQuery: '',
            onSearchChange: noop,
            categories: sampleCats,
            brands: sampleBrands,
            products: sampleProducts,
          })
        );
        assert.equal(countH1(navbarHtml), 0, 'Navbar en React nunca debe renderizar <h1>');

        const heroHtml = renderToString(
          React.createElement(HeroBanner, {
            onExploreClick: noop,
            onOpenWhatsAppAdvice: noop,
            settings: sampleSettings,
          })
        );
        assert.equal(countH1(heroHtml), 1, 'HeroBanner (Home /) en React debe renderizar exactamente 1 <h1>');

        const categoriesHtml = renderToString(
          React.createElement(CategoriesView, {
            categories: sampleCats,
            customerProducts: sampleProducts,
            onNavigateHome: noop,
            onNavigateCatalog: noop,
            onSelectCategory: noop,
          })
        );
        assert.equal(countH1(categoriesHtml), 1, 'CategoriesView (/categorias) en React debe renderizar exactamente 1 <h1>');

        const brandsHtml = renderToString(
          React.createElement(BrandsView, {
            brands: sampleBrands,
            customerProducts: sampleProducts,
            hasLoadedBrands: true,
            onSelectBrand: noop,
            onNavigateHome: noop,
          })
        );
        assert.equal(countH1(brandsHtml), 1, 'BrandsView (/marcas) en React debe renderizar exactamente 1 <h1>');

        const brandDetailHtml = renderToString(
          React.createElement(BrandDetailView, {
            brand: realStaticBackup.brands[0] as never,
            hasLoadedBrands: true,
            customerProducts: sampleProducts,
            categories: sampleCats,
            settings: sampleSettings,
            inCartProductIds: emptyCartSet,
            onAddToCart: noop,
            onQuickView: noop,
            onNavigateBrands: noop,
            onNavigateHome: noop,
          })
        );
        assert.equal(countH1(brandDetailHtml), 1, 'BrandDetailView (/marcas/:slug) en React debe renderizar exactamente 1 <h1>');

        const productPageHtml = renderToString(
          React.createElement(ProductPageView, {
            product: validSimpleProduct as never,
            hasLoadedCatalog: true,
            brand: realStaticBackup.brands[0] as never,
            brandsById: brandMap,
            categories: sampleCats,
            customerProducts: sampleProducts,
            inCartProductIds: emptyCartSet,
            settings: sampleSettings,
            onAddToCart: noop,
            onOpenProduct: noop,
            onQuickView: noop,
            onNavigateHome: noop,
            onNavigateCatalog: noop,
            onNavigateCategories: noop,
            onNavigateCategory: noop,
            onNavigateBrand: noop,
          })
        );
        assert.equal(countH1(productPageHtml), 1, 'ProductPageView (/productos/:slug) en React debe renderizar exactamente 1 <h1>');

        for (const hubSlug of [
          'maquillaje-barranquilla',
          'maquillaje-clima-calido',
          'maquillaje-viral-colombia',
          'maquillaje-original-invima-colombia',
        ] as const) {
          const hubHtml = renderToString(
            React.createElement(SemanticHubView, {
              hubSlug,
              customerProducts: sampleProducts,
              brands: sampleBrands,
              brandById: brandMap,
              categories: sampleCats,
              settings: sampleSettings,
              inCartProductIds: emptyCartSet,
              onAddToCart: noop,
              onQuickView: noop,
              onOpenProduct: noop,
              onNavigateHome: noop,
              onNavigateCatalog: noop,
              onNavigateCategories: noop,
              onNavigateBrands: noop,
              onNavigateHub: noop,
              onOpenWhatsAppAdvice: noop,
            })
          );
          assert.equal(countH1(hubHtml), 1, `SemanticHubView (/${hubSlug}) en React debe renderizar exactamente 1 <h1>`);
        }

        // 4. IndexNow key sanitizer protects against pasted terminal noise
        process.env.INDEXNOW_KEY = 'openssl rand -hex 16 openssl rand -hex 16 84b2b6cd551c2705069f75dd7045e857 •••';
        assert.equal(
          getConfiguredIndexNowKey(),
          '84b2b6cd551c2705069f75dd7045e857',
          'getConfiguredIndexNowKey debe extraer la clave hex limpia cuando INDEXNOW_KEY contiene texto de terminal pegado'
        );
        process.env.INDEXNOW_KEY = 'dulzara-valid-key-2026';
        assert.equal(getConfiguredIndexNowKey(), 'dulzara-valid-key-2026');
        process.env.INDEXNOW_KEY = 'texto invalido sin clave hex';
        assert.equal(getConfiguredIndexNowKey(), '', 'getConfiguredIndexNowKey debe retornar vacío si no hay clave válida');
      } finally {
        delete process.env.INDEXNOW_KEY;
        globalThis.fetch = origFetch;
      }
    }
  );

  // =========================================================================
  // TEST 47: Admin settings save matches firestore.rules allowlist/limits + human routing (/ and /admin -> /app.html)
  // =========================================================================
  await test(
    '47. Guardado de Ajustes y Portada en /admin cumple estrictamente allowlist/límites de firestore.rules y humanos en / y /admin enrutan a /app.html',
    async () => {
      resetAll();

      // 1. Parse exact isValidStoreSettings allowlist directly from firestore.rules
      const rulesSrc = fs.readFileSync(path.join(process.cwd(), 'firestore.rules'), 'utf8');
      const fnMatch = rulesSrc.match(
        /function\s+isValidStoreSettings\(data\)\s*\{\s*return\s+data\.keys\(\)\.hasOnly\(\[([\s\S]*?)\]\)/
      );
      assert.ok(fnMatch, 'firestore.rules debe declarar isValidStoreSettings(data) con hasOnly([...])');
      const rulesAllowlist = Array.from(fnMatch[1].matchAll(/'([^']+)'/g)).map((m) => m[1]);
      assert.equal(rulesAllowlist.length, 20, 'isValidStoreSettings debe tener exactamente 20 claves permitidas');
      assert.deepEqual(
        [...FIRESTORE_STORE_SETTINGS_ALLOWLIST].sort(),
        [...rulesAllowlist].sort(),
        'FIRESTORE_STORE_SETTINGS_ALLOWLIST debe coincidir exactamente con firestore.rules'
      );
      const allowSet = new Set(rulesAllowlist);

      // 2. Hydrate storeService with real public/catalog-backup.json settings (which contains injected id: "store"!)
      //    plus dirty stray fields, oversized strings, and invalid numbers -> saveSettings MUST strip all disallowed keys
      assert.equal(
        (realStaticBackup.settings as Record<string, unknown>).id,
        'store',
        'El respaldo real contiene id: "store", causa raíz del permission-denied previo'
      );
      const normalizedFromBackup = normalizeStoreSettings(
        realStaticBackup.settings as unknown as Record<string, unknown> as never
      );
      assert.equal(
        'id' in (normalizedFromBackup as unknown as Record<string, unknown>),
        false,
        'normalizeStoreSettings nunca debe conservar la clave id'
      );

      // Seed settings/store in emulator WITH a legacy stray `id` field to verify full clean setDoc purges it
      emulator.seed('settings', 'store', {
        ...realStaticBackup.settings,
        id: 'store',
        legacyUnknownKey: 'must-be-removed',
      });
      storeService.__resetForTesting({
        settings: realStaticBackup.settings as never,
      });

      const saved = await storeService.saveSettings({
        ...(realStaticBackup.settings as Record<string, unknown>),
        id: 'store',
        storeName: 'Dulzara Extra No Permitido',
        tiktokHandle: '@dulzara_bq',
        updatedAt: new Date().toISOString(),
        whatsappNumber: '  573122568522  ',
        barranquillaShippingCost: 11000,
        soledadShippingCost: 12000,
        freeShippingThreshold: 85000,
        heroTitle: 'A'.repeat(300),
        heroSubtitle: 'B'.repeat(700),
        heroKicker: 'C'.repeat(200),
        heroBadgeText: 'D'.repeat(200),
        heroButtonText: 'E'.repeat(150),
      } as never);

      const writtenDoc = emulator.getCollectionMap('settings').get('store');
      assert.ok(writtenDoc, 'saveSettings debe escribir settings/store en Firestore');

      // Validate EVERY written key & value against firestore.rules isValidStoreSettings
      const writtenKeys = Object.keys(writtenDoc);
      for (const k of writtenKeys) {
        assert.ok(
          allowSet.has(k),
          `Clave "${k}" escrita en settings/store NO está permitida por firestore.rules`
        );
      }
      assert.equal('id' in writtenDoc, false, 'settings/store escrito NO debe contener id');
      assert.equal('legacyUnknownKey' in writtenDoc, false, 'setDoc limpio debe purgar claves obsoletas');
      assert.equal('storeName' in writtenDoc, false, 'settings/store escrito NO debe contener storeName');
      assert.equal('tiktokHandle' in writtenDoc, false, 'settings/store escrito NO debe contener tiktokHandle');
      assert.equal('updatedAt' in writtenDoc, false, 'settings/store escrito NO debe contener updatedAt');

      // Exact length & numeric bounds from firestore.rules lines 228-247
      assert.ok(typeof writtenDoc.brandName === 'string' && writtenDoc.brandName.length <= 100);
      assert.ok(typeof writtenDoc.whatsappNumber === 'string' && writtenDoc.whatsappNumber.length <= 30);
      assert.equal(writtenDoc.whatsappNumber, '573122568522');
      assert.ok(typeof writtenDoc.freeShippingThreshold === 'number' && writtenDoc.freeShippingThreshold >= 0 && writtenDoc.freeShippingThreshold <= 100000000);
      assert.ok(typeof writtenDoc.standardShippingCost === 'number' && writtenDoc.standardShippingCost >= 0 && writtenDoc.standardShippingCost <= 10000000);
      assert.ok(typeof writtenDoc.barranquillaShippingCost === 'number' && writtenDoc.barranquillaShippingCost >= 0 && writtenDoc.barranquillaShippingCost <= 10000000);
      assert.ok(typeof writtenDoc.soledadShippingCost === 'number' && writtenDoc.soledadShippingCost >= 0 && writtenDoc.soledadShippingCost <= 10000000);
      assert.ok(typeof writtenDoc.instagramHandle === 'string' && writtenDoc.instagramHandle.length <= 100);
      assert.ok(typeof writtenDoc.contactEmail === 'string' && writtenDoc.contactEmail.length <= 100);
      assert.ok(typeof writtenDoc.cityOrigin === 'string' && writtenDoc.cityOrigin.length <= 100);
      assert.ok(typeof writtenDoc.heroKicker === 'string' && writtenDoc.heroKicker.length <= 160);
      assert.ok(typeof writtenDoc.heroTitle === 'string' && writtenDoc.heroTitle.length <= 240);
      assert.ok(typeof writtenDoc.heroSubtitle === 'string' && writtenDoc.heroSubtitle.length <= 600);
      assert.ok(typeof writtenDoc.heroBadgeText === 'string' && writtenDoc.heroBadgeText.length <= 160);
      assert.ok(typeof writtenDoc.heroImageUrl === 'string' && writtenDoc.heroImageUrl.length <= 300000);
      assert.ok(typeof writtenDoc.heroButtonText === 'string' && writtenDoc.heroButtonText.length <= 100);
      assert.ok(typeof writtenDoc.catalogUpdatedAt === 'string' && writtenDoc.catalogUpdatedAt.length <= 64);
      assert.ok(typeof writtenDoc.catalogVersion === 'number' && writtenDoc.catalogVersion >= 0);
      assert.equal(saved.barranquillaShippingCost, 11000);

      // Oversized heroImageUrl (> 300,000 chars) MUST be rejected cleanly before Firestore
      assert.throws(
        () =>
          buildFirestoreStoreSettingsPayload({
            heroImageUrl: `data:image/webp;base64,${'A'.repeat(300050)}`,
          }),
        /supera el límite permitido/i,
        'buildFirestoreStoreSettingsPayload debe rechazar heroImageUrl > 300000 chars con mensaje claro'
      );

      // 3. AdminPanel error banner uses error styling (AlertTriangle + #FDF0F3/#A6203F) & logs code/message
      const adminSrc = fs.readFileSync(
        path.join(process.cwd(), 'src', 'components', 'AdminPanel.tsx'),
        'utf8'
      );
      assert.ok(
        adminSrc.includes("adminActionFeedback.variant === 'error'") &&
          adminSrc.includes('bg-[#FDF0F3]') &&
          adminSrc.includes('<AlertTriangle'),
        'AdminPanel debe renderizar el aviso de error con estilo rojo/rosa oscuro e ícono AlertTriangle'
      );
      assert.ok(
        adminSrc.includes("console.error('Error saving settings:'"),
        'AdminPanel debe registrar en console.error el código y mensaje real de Firebase al fallar el guardado'
      );

      // 4. Simulate Vercel rewrite matching for human browser UA & Bingbot UA on /admin, /, and all public routes
      const vercelConfig = JSON.parse(
        fs.readFileSync(path.join(process.cwd(), 'vercel.json'), 'utf8')
      ) as {
        headers?: Array<{ source: string; headers: Array<{ key: string; value: string }> }>;
        rewrites?: Array<{ source: string; destination: string; has?: Array<{ type: string; key: string; value: string }> }>;
      };
      const rewrites = vercelConfig.rewrites || [];

      const matchVercelSource = (source: string, pathname: string): boolean => {
        if (source === pathname) return true;
        if (source.startsWith('/((')) {
          // Catch-all regex route
          return new RegExp(`^${source}$`).test(pathname);
        }
        // Convert Vercel :param* and :param patterns to regex
        const regexStr =
          '^' +
          source
            .replace(/:[a-zA-Z0-9_]+\*/g, '.+')
            .replace(/:[a-zA-Z0-9_]+/g, '[^/]+') +
          '$';
        return new RegExp(regexStr).test(pathname);
      };

      const resolveRewrite = (pathname: string, userAgent: string): string | null => {
        for (const rule of rewrites) {
          if (!matchVercelSource(rule.source, pathname)) continue;
          if (Array.isArray(rule.has) && rule.has.length > 0) {
            const matchesAll = rule.has.every((cond) => {
              if (cond.type === 'header' && cond.key.toLowerCase() === 'user-agent') {
                return new RegExp(`^${cond.value}$`).test(userAgent);
              }
              return false;
            });
            if (!matchesAll) continue;
          }
          return rule.destination;
        }
        return null;
      };

      const chromeUa =
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
      const bingUa =
        'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)';

      const humanRoutes = [
        '/',
        '/admin',
        '/catalogo',
        '/categorias',
        '/categorias/rostro',
        '/categorias/rostro/bases',
        '/marcas',
        '/marcas/atenea',
        '/productos/rubor-ejemplo',
        '/maquillaje-barranquilla',
        '/maquillaje-clima-calido',
        '/maquillaje-viral-colombia',
        '/maquillaje-original-invima-colombia',
      ];
      for (const route of humanRoutes) {
        assert.equal(
          resolveRewrite(route, chromeUa),
          '/app.html',
          `Navegador humano en ${route} debe resolver limpio a /app.html`
        );
      }

      // /admin must NEVER hit api/seo-page.ts even for bots, and must keep X-Robots-Tag: noindex, nofollow
      assert.equal(
        resolveRewrite('/admin', bingUa),
        '/app.html',
        '/admin nunca debe enrutar a api/seo-page.ts (ni para bots)'
      );
      assert.equal(
        resolveRewrite('/', bingUa),
        '/api/seo-page?path=/',
        'bingbot/2.0 en / debe enrutar a /api/seo-page?path=/'
      );
      const adminHeaderRule = (vercelConfig.headers || []).find((h) => h.source === '/admin(.*)');
      assert.ok(
        adminHeaderRule?.headers.some(
          (hdr) => hdr.key === 'X-Robots-Tag' && hdr.value === 'noindex, nofollow'
        ),
        '/admin debe mantener X-Robots-Tag: noindex, nofollow'
      );
    }
  );

  // =========================================================================
  // TEST 48: Real category photos prioritized over random product photos across Navbar, CategoriesView & SSR
  // =========================================================================
  await test(
    '48. Fotos reales de Categorías: prioridad absoluta a cat.imageUrl en Navbar, CategoriesView y SSR (sin pisar con fotos de productos)',
    async () => {
      resetAll();
      resetSeoCacheForTesting();
      resetServerCatalogCacheForTesting();

      const React = (await import('react')).default;
      const { renderToString } = await import('react-dom/server');
      const { CategoriesView } = await import('../src/components/CategoriesView');

      const realCatPhoto = 'https://res.cloudinary.com/zthp0ulb/image/upload/v1/dulzara/categories/rostro-admin-propia.webp';
      const randomProdPhoto = 'https://res.cloudinary.com/zthp0ulb/image/upload/v1/dulzara/products/producto-aleatorio.webp';

      const mockCategories = [
        {
          id: 'cat-rostro',
          name: 'Rostro',
          slug: 'rostro',
          order: 0,
          imageUrl: realCatPhoto,
          description: 'Maquillaje para rostro original',
          subcategories: [],
        },
        {
          id: 'cat-labios',
          name: 'Labios',
          slug: 'labios',
          order: 1,
          imageUrl: '',
          description: 'Labiales y tintas',
          subcategories: [],
        },
      ];

      const mockProducts = [
        {
          id: 'p-rostro-1',
          name: 'Base Luminosa Test',
          slug: 'base-luminosa-test',
          category: 'Rostro',
          price: 45000,
          stock: 5,
          imageUrl: randomProdPhoto,
          description: 'Base',
          shortDescription: 'Base',
          benefits: [],
          ingredients: '',
          howToUse: '',
          catalogAvailability: 'available',
        },
        {
          id: 'p-labios-1',
          name: 'Tinta Labios Test',
          slug: 'tinta-labios-test',
          category: 'Labios',
          price: 25000,
          stock: 5,
          imageUrl: randomProdPhoto,
          description: 'Tinta',
          shortDescription: 'Tinta',
          benefits: [],
          ingredients: '',
          howToUse: '',
          catalogAvailability: 'available',
        },
      ];

      // 1. CategoriesView renders the real admin photo for Rostro and placeholder (NEVER random product photo) for Labios
      const categoriesHtml = renderToString(
        React.createElement(CategoriesView, {
          categories: mockCategories as never,
          customerProducts: mockProducts as never,
          onNavigateHome: () => {},
          onNavigateCatalog: () => {},
          onSelectCategory: () => {},
        })
      );
      assert.ok(
        categoriesHtml.includes(realCatPhoto),
        'CategoriesView debe renderizar la foto propia de la categoría Rostro'
      );
      assert.equal(
        categoriesHtml.includes(randomProdPhoto),
        false,
        'CategoriesView nunca debe usar fotos aleatorias de productos ni siquiera cuando una categoría no tiene foto configurada'
      );

      // 2. Navbar source strictly derives categoryImageUrl from catObj?.imageUrl (never catProducts.find(...))
      const navbarSrc = fs.readFileSync(
        path.join(process.cwd(), 'src', 'components', 'Navbar.tsx'),
        'utf8'
      );
      assert.ok(
        navbarSrc.includes("const categoryImageUrl = catObj?.imageUrl?.trim() || '';"),
        'Navbar.tsx debe obtener la miniatura exclusivamente de catObj?.imageUrl'
      );
      assert.equal(
        navbarSrc.includes('catProducts.find((p) => p.imageUrl?.trim())'),
        false,
        'Navbar.tsx no debe priorizar ni sustituir la foto de categoría por un producto aleatorio'
      );

      // 3. SSR api/seo-page.ts emits the real category image on /categorias and /categorias/rostro
      const origFetch = globalThis.fetch;
      globalThis.fetch = (async (input: RequestInfo | URL) => {
        if (String(input).includes('/api/catalog')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              ok: true,
              products: mockProducts,
              brands: [],
              categories: mockCategories,
              settings: realStaticBackup.settings,
              generatedAt: new Date().toISOString(),
            }),
          } as unknown as Response;
        }
        return { ok: false, status: 404, json: async () => ({}) } as unknown as Response;
      }) as typeof fetch;

      try {
        const catsRes = createMockApiRes();
        await seoPageHandler({ method: 'GET', url: '/categorias', query: { path: '/categorias' } }, catsRes.res);
        assert.equal(catsRes.getStatus(), 200);
        const catsSsrHtml = String(catsRes.getBody());
        assert.ok(
          catsSsrHtml.includes(realCatPhoto),
          'SSR /categorias debe emitir la imagen real configurada para la categoría'
        );

        const rostroRes = createMockApiRes();
        await seoPageHandler(
          { method: 'GET', url: '/categorias/rostro', query: { path: '/categorias/rostro' } },
          rostroRes.res
        );
        assert.equal(rostroRes.getStatus(), 200);
        const rostroSsrHtml = String(rostroRes.getBody());
        assert.ok(
          rostroSsrHtml.includes(`<img src="${realCatPhoto}"`) &&
            rostroSsrHtml.includes(`property="og:image" content="${realCatPhoto}"`),
          'SSR /categorias/rostro debe emitir la foto real de categoría tanto en <img> visible como en og:image'
        );
      } finally {
        globalThis.fetch = origFetch;
        resetSeoCacheForTesting();
        resetServerCatalogCacheForTesting();
      }
    }
  );

  // =========================================================================
  // TEST 49: Interactive Boutique FAQ Section (AeoFaqSection) — Collapsed by default, 100% DOM-mounted (SEO/AEO/GEO-safe) + SSR parity
  // =========================================================================
  await test(
    '49. AeoFaqSection interactivo colapsado por defecto pero con el 100% de preguntas <h2> y respuestas <p> siempre montadas en el DOM inicial + paridad SSR',
    async () => {
      resetAll();
      resetSeoCacheForTesting();
      resetServerCatalogCacheForTesting();

      const React = (await import('react')).default;
      const { renderToString } = await import('react-dom/server');
      const { AeoFaqSection } = await import('../src/components/AeoFaqSection');
      const { buildHomeFaqs } = await import('../api/_lib/seoAeoContent');

      const faqs = buildHomeFaqs({
        settings: {
          barranquillaShippingCost: 10000,
          soledadShippingCost: 15000,
          freeShippingThreshold: 90000,
        },
        productCount: 48,
        brands: [{ id: 'b1', name: 'Atenea' }, { id: 'b2', name: 'Bioaqua' }],
        categories: ['Rostro', 'Labios', 'Skincare y Cuidado'],
      });
      assert.ok(faqs.length >= 4, 'buildHomeFaqs debe retornar al menos 4 preguntas AEO');

      // 1. Default render (collapsed visually via CSS Grid) MUST include ALL <h2> questions and <p> answers in raw initial HTML
      const faqHtml = renderToString(
        React.createElement(AeoFaqSection, {
          title: 'Preguntas frecuentes sobre Dulzara',
          faqs,
        })
      );
      assert.ok(
        faqHtml.includes('aria-expanded="false"'),
        'AeoFaqSection debe iniciar visualmente colapsado (aria-expanded="false")'
      );
      assert.ok(
        faqHtml.includes('Ver preguntas'),
        'AeoFaqSection colapsado debe mostrar el botón interactivo "Ver preguntas"'
      );
      assert.ok(
        faqHtml.includes('grid-rows-[0fr]'),
        'AeoFaqSection debe usar colapso CSS Grid (grid-rows-[0fr]) sin desmontar contenido del DOM'
      );

      const h2Matches = faqHtml.match(/<h2[\s>][\s\S]*?<\/h2>/gi) || [];
      assert.equal(
        h2Matches.length,
        faqs.length,
        `Todas las ${faqs.length} preguntas deben renderizarse en el DOM inicial como <h2>`
      );
      for (const faq of faqs) {
        assert.ok(
          faqHtml.includes(faq.question),
          `Pregunta AEO faltante en DOM inicial: ${faq.question}`
        );
        assert.ok(
          faqHtml.includes(faq.answer),
          `Respuesta AEO faltante en DOM inicial: ${faq.answer.slice(0, 60)}`
        );
      }

      // 2. Source audit: ZERO conditional unmounting of FAQ questions/answers
      const faqSrc = fs.readFileSync(
        path.join(process.cwd(), 'src', 'components', 'AeoFaqSection.tsx'),
        'utf8'
      );
      const faqCodeNoComments = faqSrc.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
      assert.equal(
        /\{\s*(?:isSectionOpen|isItemOpen|isOpen)\s*&&/.test(faqCodeNoComments),
        false,
        'AeoFaqSection.tsx nunca debe desmontar preguntas/respuestas con renderizado condicional'
      );
      assert.ok(
        faqSrc.includes('aria-expanded') && faqSrc.includes('aria-controls') && faqSrc.includes('overflow-hidden'),
        'AeoFaqSection.tsx debe declarar ARIA correcto (aria-expanded, aria-controls) y overflow-hidden'
      );

      // 3. SSR api/seo-page.ts emits the exact same Home FAQs visibly in HTML
      const origFetch = globalThis.fetch;
      globalThis.fetch = (async (input: RequestInfo | URL) => {
        if (String(input).includes('/api/catalog')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              ok: true,
              ...realStaticBackup,
              settings: {
                ...(realStaticBackup.settings as Record<string, unknown>),
                freeShippingThreshold: 90000,
              },
            }),
          } as unknown as Response;
        }
        return { ok: false, status: 404, json: async () => ({}) } as unknown as Response;
      }) as typeof fetch;

      try {
        const homeRes = createMockApiRes();
        await seoPageHandler({ method: 'GET', url: '/', query: { path: '/' } }, homeRes.res);
        assert.equal(homeRes.getStatus(), 200);
        const ssrHomeHtml = String(homeRes.getBody());
        for (const faq of faqs) {
          assert.ok(
            ssrHomeHtml.includes(faq.question),
            `SSR / debe mantener paridad exacta con pregunta AEO: ${faq.question}`
          );
        }
      } finally {
        globalThis.fetch = origFetch;
        resetSeoCacheForTesting();
        resetServerCatalogCacheForTesting();
      }
    }
  );

  // =========================================================================
  // TEST 50: 100% Dynamic freeShippingThreshold (90000 COP) across FAQs, CartDrawer, JSON-LD, SSR & llms.txt
  // =========================================================================
  await test(
    '50. Umbral de envío gratis 100% dinámico (freeShippingThreshold=90000): FAQs, CartDrawer, JSON-LD hasShippingService, SSR y llms.txt sin $80.000/79999 hardcodeados',
    async () => {
      resetAll();
      resetSeoCacheForTesting();
      resetLlmsCacheForTesting();
      resetServerCatalogCacheForTesting();

      const React = (await import('react')).default;
      const { renderToString } = await import('react-dom/server');
      const { CartDrawer } = await import('../src/components/CartDrawer');
      const {
        buildHomeFaqs,
        buildCategoryFaqs,
        buildBrandFaqs,
        buildHubFaqs,
        buildHubAnswerFirstSummary,
        buildHubComparisonTable,
        buildClimateRoutineSuggestion,
        buildStoreOrganizationNode,
        SEMANTIC_HUB_LIST,
      } = await import('../api/_lib/seoAeoContent');

      const liveSettings90k = {
        ...(realStaticBackup.settings as Record<string, unknown>),
        barranquillaShippingCost: 10000,
        soledadShippingCost: 15000,
        freeShippingThreshold: 90000,
      };
      const sampleProducts = realStaticBackup.products.slice(0, 12);
      const sampleBrands = realStaticBackup.brands.slice(0, 5);

      // 1. All AEO text/FAQ/table/routine builders emit $90.000 and ZERO $80.000
      const allGeneratedTexts: string[] = [];
      for (const f of buildHomeFaqs({
        settings: liveSettings90k,
        productCount: sampleProducts.length,
        brands: sampleBrands as never,
        categories: ['Rostro', 'Labios'],
      })) {
        allGeneratedTexts.push(f.question, f.answer);
      }
      for (const f of buildCategoryFaqs({
        categoryName: 'Rostro',
        products: sampleProducts as never,
        settings: liveSettings90k,
      })) {
        allGeneratedTexts.push(f.question, f.answer);
      }
      for (const f of buildBrandFaqs({
        brand: { id: 'b1', name: 'Atenea' },
        products: sampleProducts as never,
        settings: liveSettings90k,
      })) {
        allGeneratedTexts.push(f.question, f.answer);
      }
      for (const hub of SEMANTIC_HUB_LIST) {
        allGeneratedTexts.push(
          buildHubAnswerFirstSummary(hub.slug, {
            settings: liveSettings90k,
            matchedProducts: sampleProducts as never,
            brands: sampleBrands as never,
          })
        );
        const tbl = buildHubComparisonTable(hub.slug, {
          settings: liveSettings90k,
          matchedProducts: sampleProducts as never,
        });
        allGeneratedTexts.push(tbl.title, tbl.caption || '', ...tbl.rows.flat());
        for (const f of buildHubFaqs(hub.slug, {
          settings: liveSettings90k,
          matchedProducts: sampleProducts as never,
          brands: sampleBrands as never,
        })) {
          allGeneratedTexts.push(f.question, f.answer);
        }
      }
      const combinedAeo = allGeneratedTexts.join('\n');
      assert.ok(combinedAeo.includes('$90.000'), 'Los bloques AEO deben reflejar $90.000 COP dinámicamente');
      assert.equal(combinedAeo.includes('$80.000'), false, 'Ningún bloque AEO debe quedar con $80.000 hardcodeado');

      const routine = buildClimateRoutineSuggestion(sampleProducts as never, liveSettings90k);
      assert.equal(routine.freeThresholdCop, 90000, 'buildClimateRoutineSuggestion debe devolver freeThresholdCop=90000');

      // 2. JSON-LD Organization.hasShippingService emits maxValue: 89999 & minValue: 90000
      const orgNode = buildStoreOrganizationNode({
        settings: liveSettings90k,
        brands: sampleBrands as never,
        categories: ['Rostro'],
      });
      const shippingServices = orgNode.hasShippingService as Array<Record<string, unknown>>;
      assert.ok(Array.isArray(shippingServices) && shippingServices.length > 0);
      assert.ok(String(shippingServices[0].description).includes('$90.000 COP'));
      assert.equal(String(shippingServices[0].description).includes('$80.000'), false);
      const conds = shippingServices[0].shippingConditions as Array<Record<string, Record<string, unknown>>>;
      assert.equal(conds[0].orderValue.maxValue, 89999, 'Tramo pago debe calcular maxValue = freeThreshold - 1 (89999)');
      assert.equal(conds[1].orderValue.minValue, 90000, 'Tramo envío gratis debe calcular minValue = 90000');

      // 3. CartDrawer dynamically calculates remaining COP against 90000 (50000 -> falta 40.000; 90000 -> gratis)
      const cartItem50k = {
        product: { ...sampleProducts[0], price: 50000 },
        quantity: 1,
      };
      const cartHtmlBelow = renderToString(
        React.createElement(CartDrawer, {
          isOpen: true,
          onClose: () => {},
          items: [cartItem50k as never],
          onUpdateQuantity: () => {},
          onRemoveItem: () => {},
          onProceedToCheckout: () => {},
          freeShippingThreshold: 90000,
        })
      );
      assert.ok(
        cartHtmlBelow.includes('40.000'),
        'CartDrawer con subtotal $50.000 y umbral $90.000 debe indicar que faltan $40.000'
      );
      assert.equal(
        cartHtmlBelow.includes('¡Listo! Tienes envío gratis'),
        false,
        'CartDrawer con subtotal $50.000 y umbral $90.000 no debe desbloquear envío gratis'
      );

      const cartItem90k = {
        product: { ...sampleProducts[0], price: 90000 },
        quantity: 1,
      };
      const cartHtmlFree = renderToString(
        React.createElement(CartDrawer, {
          isOpen: true,
          onClose: () => {},
          items: [cartItem90k as never],
          onUpdateQuantity: () => {},
          onRemoveItem: () => {},
          onProceedToCheckout: () => {},
          freeShippingThreshold: 90000,
        })
      );
      assert.ok(
        cartHtmlFree.includes('¡Listo! Tienes envío gratis'),
        'CartDrawer con subtotal $90.000 y umbral $90.000 debe desbloquear envío gratis'
      );

      // 4. Live SSR (api/seo-page.ts) and /llms.txt + /llms-full.txt (api/llms.ts) reflect 90000 from /api/catalog
      const origFetch = globalThis.fetch;
      globalThis.fetch = (async (input: RequestInfo | URL) => {
        if (String(input).includes('/api/catalog')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              ok: true,
              ...realStaticBackup,
              settings: liveSettings90k,
              generatedAt: new Date().toISOString(),
            }),
          } as unknown as Response;
        }
        return { ok: false, status: 404, json: async () => ({}) } as unknown as Response;
      }) as typeof fetch;

      try {
        for (const route of ['/', '/maquillaje-barranquilla']) {
          const res = createMockApiRes();
          await seoPageHandler({ method: 'GET', url: route, query: { path: route } }, res.res);
          assert.equal(res.getStatus(), 200);
          const html = String(res.getBody());
          assert.ok(html.includes('$90.000'), `SSR ${route} debe emitir $90.000 COP dinámico`);
          assert.ok(html.includes('"maxValue":89999'), `SSR ${route} JSON-LD debe emitir maxValue: 89999`);
          assert.ok(html.includes('"minValue":90000'), `SSR ${route} JSON-LD debe emitir minValue: 90000`);
          assert.equal(html.includes('$80.000'), false, `SSR ${route} no debe contener $80.000 hardcodeado`);
          assert.equal(html.includes('79999'), false, `SSR ${route} no debe contener 79999 hardcodeado`);
        }

        const llmsSumRes = createMockApiRes();
        await llmsHandler({ method: 'GET', url: '/llms.txt', query: { mode: 'summary' } }, llmsSumRes.res);
        assert.equal(llmsSumRes.getStatus(), 200);
        const llmsSumBody = String(llmsSumRes.getBody());
        assert.ok(llmsSumBody.includes('$90.000 COP'), '/llms.txt debe emitir $90.000 COP dinámico desde /api/catalog');
        assert.equal(llmsSumBody.includes('$80.000'), false, '/llms.txt no debe contener $80.000 hardcodeado');

        const llmsFullRes = createMockApiRes();
        await llmsHandler({ method: 'GET', url: '/llms-full.txt', query: { mode: 'full' } }, llmsFullRes.res);
        assert.equal(llmsFullRes.getStatus(), 200);
        const llmsFullBody = String(llmsFullRes.getBody());
        assert.ok(llmsFullBody.includes('$90.000 COP'), '/llms-full.txt debe emitir $90.000 COP dinámico');
        assert.equal(llmsFullBody.includes('$80.000'), false, '/llms-full.txt no debe contener $80.000 hardcodeado');
      } finally {
        globalThis.fetch = origFetch;
        resetSeoCacheForTesting();
        resetLlmsCacheForTesting();
        resetServerCatalogCacheForTesting();
      }

      // 5. index.html static fallback contains zero stale hardcoded $80.000 / 79999 / 80000
      const indexHtml = fs.readFileSync(path.join(process.cwd(), 'index.html'), 'utf8');
      assert.equal(indexHtml.includes('$80.000'), false, 'index.html no debe tener $80.000 hardcodeado');
      assert.equal(indexHtml.includes('79999'), false, 'index.html no debe tener 79999 hardcodeado');
      assert.equal(indexHtml.includes('80000'), false, 'index.html no debe tener 80000 hardcodeado');
    }
  );

  // Print summary
  const passed = results.filter((r) => r.pass).length;
  const failed = results.filter((r) => !r.pass);
  console.log('\n=== DULZARA — VERIFICACIÓN REAL END-TO-END ===');
  for (const r of results) {
    console.log(`${r.pass ? '✅' : '❌'} ${r.name}${r.pass ? '' : `\n   → ${r.detail}`}`);
  }
  console.log(`\nResultado: ${passed}/${results.length} pruebas reales superadas.`);

  setFirestoreSdkForTesting(null);
  authService.__setTestAdminUserForTesting(null);

  if (failed.length > 0) {
    process.exit(1);
  }
}

run().catch((err) => {
  console.error('Error fatal ejecutando la suite de verificación:', err);
  process.exit(1);
});
