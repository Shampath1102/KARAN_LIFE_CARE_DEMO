import { createEmptyDatabase } from '../data/defaultData';
import { DeletedRecord, ErpDatabase } from '../types/erp';

const DB_NAME = 'karan_life_care_erp_db';
const DB_VERSION = 1;
const STORE_NAME = 'erp_store';
const DATA_KEY = 'primary_database';
const LS_BACKUP_KEY = 'karan_life_care_erp_backup_v1';
const SYNC_META_KEY = 'karan_life_care_sync_meta_v1';
const UNTOUCHED_SAMPLE_TIMESTAMP = '2026-11-10T09:30:00.000Z';

export interface SyncMetadata {
  lastSyncedAt: string | null;
  driveFileId: string | null;
  lastSyncedByDevice: string | null;
}

export function loadSyncMeta(): SyncMetadata {
  try {
    const raw = localStorage.getItem(SYNC_META_KEY);
    if (!raw) return { lastSyncedAt: null, driveFileId: null, lastSyncedByDevice: null };
    return JSON.parse(raw) as SyncMetadata;
  } catch {
    return { lastSyncedAt: null, driveFileId: null, lastSyncedByDevice: null };
  }
}

export function saveSyncMeta(meta: SyncMetadata): void {
  try {
    localStorage.setItem(SYNC_META_KEY, JSON.stringify(meta));
  } catch {
    // Ignore storage quota warnings
  }
}

function openIdb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB open error'));
  });
}

function normalizeLoadedCompany(db: ErpDatabase): ErpDatabase {
  if (db.company?.upiId === '7010371772@upi' && !db.company.bankQrDataUrl) {
    return {
      ...db,
      company: {
        ...db.company,
        upiId: 'e.karansingh13472@okicici',
      },
    };
  }
  return db;
}

export async function loadDatabase(): Promise<ErpDatabase> {
  const wantsFreshReset =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('fresh') === '1';

  const clearFreshQueryParam = () => {
    if (typeof window === 'undefined') return;
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.has('fresh')) {
        url.searchParams.delete('fresh');
        const nextUrl = url.pathname + (url.search ? url.search : '') + url.hash;
        window.history.replaceState({}, '', nextUrl);
      }
    } catch {
      // Ignore URL rewrite errors
    }
  };

  try {
    const idb = await openIdb();
    const record = await new Promise<ErpDatabase | undefined>((resolve, reject) => {
      const tx = idb.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(DATA_KEY);
      req.onsuccess = () => resolve(req.result as ErpDatabase | undefined);
      req.onerror = () => reject(req.error);
    });
    if (record && record.company && Array.isArray(record.items)) {
      if (wantsFreshReset) {
        const fresh = createEmptyDatabase();
        fresh.company = { ...normalizeLoadedCompany(record).company };
        fresh.deviceLabel = record.deviceLabel || fresh.deviceLabel;
        await saveDatabase(fresh);
        clearFreshQueryParam();
        return fresh;
      }
      if (record.lastModifiedAt === UNTOUCHED_SAMPLE_TIMESTAMP) {
        const empty = createEmptyDatabase();
        await saveDatabase(empty);
        return empty;
      }
      return normalizeLoadedCompany(record);
    }
  } catch {
    // Fallback to localStorage
  }

  try {
    const lsRaw = localStorage.getItem(LS_BACKUP_KEY);
    if (lsRaw) {
      const parsed = JSON.parse(lsRaw) as ErpDatabase;
      if (parsed && parsed.company && Array.isArray(parsed.items)) {
        if (wantsFreshReset) {
          const fresh = createEmptyDatabase();
          fresh.company = { ...normalizeLoadedCompany(parsed).company };
          fresh.deviceLabel = parsed.deviceLabel || fresh.deviceLabel;
          await saveDatabase(fresh);
          clearFreshQueryParam();
          return fresh;
        }
        if (parsed.lastModifiedAt === UNTOUCHED_SAMPLE_TIMESTAMP) {
          const empty = createEmptyDatabase();
          await saveDatabase(empty);
          return empty;
        }
        return normalizeLoadedCompany(parsed);
      }
    }
  } catch {
    // Ignore corrupted backup
  }

  const initial = createEmptyDatabase();
  await saveDatabase(initial);
  if (wantsFreshReset) clearFreshQueryParam();
  return initial;
}

export async function saveDatabase(db: ErpDatabase): Promise<void> {
  try {
    localStorage.setItem(LS_BACKUP_KEY, JSON.stringify(db));
  } catch {
    // Ignore if localStorage exceeds 5MB; IndexedDB holds full capacity
  }

  try {
    const idb = await openIdb();
    await new Promise<void>((resolve, reject) => {
      const tx = idb.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.put(db, DATA_KEY);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {
    // IndexedDB unavailable; localStorage already updated
  }
}

function mergeById<T extends { id: string; updatedAt: string }>(
  localList: T[],
  remoteList: T[],
  deletedMap: Map<string, string>
): T[] {
  const map = new Map<string, T>();

  const consider = (entry: T) => {
    const delAt = deletedMap.get(entry.id);
    if (delAt && delAt >= entry.updatedAt) {
      return;
    }
    const existing = map.get(entry.id);
    if (!existing || entry.updatedAt > existing.updatedAt) {
      map.set(entry.id, entry);
    }
  };

  for (const item of localList) consider(item);
  for (const item of remoteList) consider(item);

  return Array.from(map.values());
}

/**
 * Conflict-safe two-way merge between Windows Laptop and Android Tablet offline databases.
 * Preserves newer record-level edits from both devices and respects deletion tombstones.
 */
export function mergeErpDatabases(local: ErpDatabase, remote: ErpDatabase): ErpDatabase {
  const tombstoneMap = new Map<string, DeletedRecord>();
  for (const d of [...(local.deleted || []), ...(remote.deleted || [])]) {
    const prev = tombstoneMap.get(d.id);
    if (!prev || d.deletedAt > prev.deletedAt) {
      tombstoneMap.set(d.id, d);
    }
  }

  const deletedLookup = new Map<string, string>();
  tombstoneMap.forEach((v, k) => deletedLookup.set(k, v.deletedAt));

  const mergedCompany =
    remote.company.updatedAt > local.company.updatedAt ? remote.company : local.company;

  // Merge items and also merge their batches by batch.id
  const itemMap = new Map<string, typeof local.items[number]>();
  for (const itm of [...local.items, ...remote.items]) {
    const delAt = deletedLookup.get(itm.id);
    if (delAt && delAt >= itm.updatedAt) continue;
    const prev = itemMap.get(itm.id);
    if (!prev) {
      itemMap.set(itm.id, { ...itm, batches: [...itm.batches] });
    } else {
      const winner = itm.updatedAt > prev.updatedAt ? itm : prev;
      const mergedBatches = mergeById(prev.batches, itm.batches, deletedLookup);
      itemMap.set(itm.id, { ...winner, batches: mergedBatches });
    }
  }

  const mergedParties = mergeById(local.parties, remote.parties, deletedLookup);
  const mergedSales = mergeById(local.sales, remote.sales, deletedLookup).sort((a, b) =>
    b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)
  );
  const mergedPurchases = mergeById(local.purchases, remote.purchases, deletedLookup).sort((a, b) =>
    b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)
  );
  const mergedVouchers = mergeById(local.vouchers, remote.vouchers, deletedLookup).sort((a, b) =>
    b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)
  );
  const mergedWriteOffs = mergeById(
    local.writeOffs || [],
    remote.writeOffs || [],
    deletedLookup
  ).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));

  // Prune tombstones older than 60 days to keep sync payload compact
  const cutoff = new Date(Date.now() - 60 * 24 * 60 * 60 * 1000).toISOString();
  const prunedDeleted = Array.from(tombstoneMap.values()).filter((d) => d.deletedAt > cutoff);

  const mergedLowStockConfig =
    local.lowStockConfig && remote.lowStockConfig
      ? remote.lowStockConfig.updatedAt > local.lowStockConfig.updatedAt
        ? remote.lowStockConfig
        : local.lowStockConfig
      : local.lowStockConfig ?? remote.lowStockConfig;

  return {
    schemaVersion: Math.max(local.schemaVersion || 1, remote.schemaVersion || 1),
    lastModifiedAt: new Date().toISOString(),
    deviceLabel: local.deviceLabel,
    company: mergedCompany,
    lowStockConfig: mergedLowStockConfig,
    items: Array.from(itemMap.values()),
    parties: mergedParties,
    sales: mergedSales,
    purchases: mergedPurchases,
    vouchers: mergedVouchers,
    writeOffs: mergedWriteOffs,
    deleted: prunedDeleted,
  };
}
