/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useState } from 'react';
import { User } from 'firebase/auth';
import { WifiOff } from 'lucide-react';
import { A4InvoiceGalleryView } from './components/A4InvoiceGalleryView';
import { DashboardView } from './components/DashboardView';
import {
  ExpiryDamagedView,
  WriteOffDraftTarget,
} from './components/ExpiryDamagedView';
import { InventoryView } from './components/InventoryView';
import { InvoicePrintModal } from './components/InvoicePrintModal';
import { InvoicesView } from './components/InvoicesView';
import { PartiesLedgerView } from './components/PartiesLedgerView';
import { PayablesReceivablesView } from './components/PayablesReceivablesView';
import {
  EditPurchaseDraft,
  PurchaseEntryView,
  ReorderDraft,
} from './components/PurchaseEntryView';
import { ReportsView } from './components/ReportsView';
import { EditSaleDraft, SaleBillingView } from './components/SaleBillingView';
import { Sidebar } from './components/Sidebar';
import { StockSalesStatementView } from './components/StockSalesStatementView';
import { SyncAndBackupView } from './components/SyncAndBackupView';
import { TopBar } from './components/TopBar';
import { createEmptyDatabase } from './data/defaultData';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import { useTheme } from './hooks/useTheme';
import { initAuth } from './services/googleAuth';
import {
  loadDatabase,
  loadSyncMeta,
  saveDatabase,
  saveSyncMeta,
  SyncMetadata,
} from './services/storage';
import {
  Batch,
  CompanyProfile,
  ErpDatabase,
  Item,
  LedgerVoucher,
  LowStockConfig,
  Party,
  PurchaseBill,
  PurchaseLine,
  SaleInvoice,
  StockWriteOff,
  ViewId,
  WriteOffReason,
} from './types/erp';
import { generateId, generateNextWriteOffRefNo } from './utils/formatters';

export default function App() {
  const [db, setDb] = useState<ErpDatabase | null>(null);
  const [activeView, setActiveView] = useState<ViewId>('dashboard');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [printInvoice, setPrintInvoice] = useState<SaleInvoice | null>(null);
  const [a4SheetInvoiceId, setA4SheetInvoiceId] = useState<string | null>(null);
  const [reorderDraft, setReorderDraft] = useState<ReorderDraft | null>(null);
  const [editSaleDraft, setEditSaleDraft] = useState<EditSaleDraft | null>(null);
  const [editPurchaseDraft, setEditPurchaseDraft] = useState<EditPurchaseDraft | null>(
    null
  );
  const [invoicesInitialTab, setInvoicesInitialTab] = useState<'customer' | 'supplier'>(
    'customer'
  );
  const [writeOffDraft, setWriteOffDraft] = useState<WriteOffDraftTarget | null>(null);

  const [authUser, setAuthUser] = useState<User | null>(null);
  const [hasDriveToken, setHasDriveToken] = useState(false);
  const [syncMeta, setSyncMeta] = useState<SyncMetadata>(() => loadSyncMeta());

  const isOnline = useOnlineStatus();
  const { theme, setTheme, toggleTheme } = useTheme();

  useEffect(() => {
    let mounted = true;
    loadDatabase()
      .then((loaded) => {
        if (mounted) setDb(loaded);
      })
      .catch(() => {
        if (mounted) setDb(createEmptyDatabase());
      });
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    const unsubscribe = initAuth(
      (user) => {
        setAuthUser(user);
        setHasDriveToken(true);
      },
      (user) => {
        setAuthUser(user);
        setHasDriveToken(false);
      }
    );
    return () => unsubscribe();
  }, []);

  // Windows MARG ERP keyboard shortcuts (Alt+D, Alt+N, Alt+V, Alt+A, Alt+P, Alt+I, Alt+L, Alt+G, Alt+S)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!e.altKey) return;
      const k = e.key.toLowerCase();
      const map: Record<string, ViewId> = {
        d: 'dashboard',
        n: 'billing',
        v: 'invoices',
        a: 'invoice-sheet',
        p: 'purchase',
        i: 'inventory',
        e: 'expiry-damaged',
        h: 'stock-statement',
        l: 'parties',
        r: 'payables-receivables',
        g: 'reports',
        s: 'sync',
      };
      if (map[k]) {
        e.preventDefault();
        setActiveView(map[k]);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const commitDatabase = useCallback((updater: (prev: ErpDatabase) => ErpDatabase) => {
    setDb((prev) => {
      if (!prev) return prev;
      const next = updater(prev);
      const stamped: ErpDatabase = {
        ...next,
        lastModifiedAt: new Date().toISOString(),
      };
      void saveDatabase(stamped);
      return stamped;
    });
  }, []);

  const reconcileItemsForSaleChange = useCallback(
    (
      items: Item[],
      oldInvoice: SaleInvoice | null,
      newInvoice: SaleInvoice | null,
      now: string
    ): Item[] => {
      const affectedItemIds = new Set<string>();
      if (oldInvoice) {
        for (const l of oldInvoice.lines) affectedItemIds.add(l.itemId);
      }
      if (newInvoice) {
        for (const l of newInvoice.lines) affectedItemIds.add(l.itemId);
      }
      if (affectedItemIds.size === 0) return items;

      const reverseSign = oldInvoice
        ? oldInvoice.billType === 'credit-note'
          ? -1
          : 1
        : 0;
      const applySign = newInvoice
        ? newInvoice.billType === 'credit-note'
          ? 1
          : -1
        : 0;

      return items.map((itm) => {
        if (!affectedItemIds.has(itm.id)) return itm;

        const oldLines = oldInvoice
          ? oldInvoice.lines.filter((l) => l.itemId === itm.id)
          : [];
        const newLines = newInvoice
          ? newInvoice.lines.filter((l) => l.itemId === itm.id)
          : [];

        const updatedBatches = itm.batches.map((bat) => {
          const matchesBatch = (batchId: string, batchNo: string) =>
            bat.id === batchId ||
            (batchNo &&
              bat.batchNo.trim().toUpperCase() === batchNo.trim().toUpperCase());

          const oldMatch = oldLines.filter((l) => matchesBatch(l.batchId, l.batchNo));
          const newMatch = newLines.filter((l) => matchesBatch(l.batchId, l.batchNo));
          if (oldMatch.length === 0 && newMatch.length === 0) return bat;

          let nextQty = bat.qty;
          let nextFree = bat.freeQty;

          // 1. Reverse old invoice lines
          if (oldMatch.length > 0) {
            const oldQty = oldMatch.reduce((s, l) => s + l.qty, 0);
            const oldFree = oldMatch.reduce((s, l) => s + l.freeQty, 0);
            nextQty += reverseSign * oldQty;
            nextFree += reverseSign * oldFree;
          }

          // 2. Apply new invoice lines
          if (newMatch.length > 0) {
            const newQty = newMatch.reduce((s, l) => s + l.qty, 0);
            const newFree = newMatch.reduce((s, l) => s + l.freeQty, 0);
            nextQty += applySign * newQty;
            nextFree += applySign * newFree;
          }

          // 3. Carry overflow cleanly between qty & freeQty and clamp >= 0
          if (nextQty < 0 && nextFree > 0) {
            nextFree += nextQty;
            nextQty = 0;
          }
          if (nextFree < 0 && nextQty > 0) {
            nextQty += nextFree;
            nextFree = 0;
          }

          return {
            ...bat,
            qty: Math.max(0, nextQty),
            freeQty: Math.max(0, nextFree),
            updatedAt: now,
          };
        });

        return { ...itm, batches: updatedBatches, updatedAt: now };
      });
    },
    []
  );

  const handleSaveInvoice = useCallback(
    (invoice: SaleInvoice) => {
      const now = new Date().toISOString();
      commitDatabase((prev) => {
        const updatedItems = reconcileItemsForSaleChange(
          prev.items,
          null,
          invoice,
          now
        );
        return {
          ...prev,
          items: updatedItems,
          sales: [invoice, ...prev.sales],
        };
      });
    },
    [commitDatabase, reconcileItemsForSaleChange]
  );

  const handleUpdateInvoice = useCallback(
    (updatedInvoice: SaleInvoice) => {
      const now = new Date().toISOString();
      commitDatabase((prev) => {
        const existing = prev.sales.find((s) => s.id === updatedInvoice.id);
        if (!existing) return prev;

        const updatedItems = reconcileItemsForSaleChange(
          prev.items,
          existing,
          updatedInvoice,
          now
        );
        return {
          ...prev,
          items: updatedItems,
          sales: prev.sales.map((s) =>
            s.id === updatedInvoice.id ? { ...updatedInvoice, updatedAt: now } : s
          ),
          vouchers: prev.vouchers.map((v) =>
            v.linkedBillId === updatedInvoice.id
              ? { ...v, linkedBillNo: updatedInvoice.invoiceNo, updatedAt: now }
              : v
          ),
        };
      });
    },
    [commitDatabase, reconcileItemsForSaleChange]
  );

  const handleDeleteInvoice = useCallback(
    (invoiceId: string) => {
      const now = new Date().toISOString();
      commitDatabase((prev) => {
        const target = prev.sales.find((s) => s.id === invoiceId);
        if (!target) return prev;

        const updatedItems = reconcileItemsForSaleChange(
          prev.items,
          target,
          null,
          now
        );

        return {
          ...prev,
          items: updatedItems,
          sales: prev.sales.filter((s) => s.id !== invoiceId),
          vouchers: prev.vouchers.map((v) =>
            v.linkedBillId === invoiceId
              ? {
                  ...v,
                  linkedBillId: undefined,
                  linkedBillNo: undefined,
                  linkedBillKind: undefined,
                  updatedAt: now,
                }
              : v
          ),
          deleted: [
            ...prev.deleted,
            { id: invoiceId, collection: 'sales', deletedAt: now },
          ],
        };
      });
    },
    [commitDatabase, reconcileItemsForSaleChange]
  );

  const reconcileItemsForPurchaseChange = useCallback(
    (
      items: Item[],
      oldLines: PurchaseLine[],
      newLines: PurchaseLine[],
      allSales: SaleInvoice[],
      otherPurchases: PurchaseBill[],
      now: string
    ): Item[] => {
      const affectedItemIds = new Set<string>();
      for (const l of oldLines) affectedItemIds.add(l.itemId);
      for (const l of newLines) affectedItemIds.add(l.itemId);
      if (affectedItemIds.size === 0) return items;

      const saleBatchIds = new Set<string>();
      for (const sale of allSales) {
        for (const sl of sale.lines) {
          saleBatchIds.add(sl.batchId);
        }
      }

      return items.map((itm) => {
        if (!affectedItemIds.has(itm.id)) return itm;

        const prevLines = oldLines.filter((l) => l.itemId === itm.id);
        const nextLines = newLines.filter((l) => l.itemId === itm.id);

        const nextBatches: Batch[] = itm.batches.map((b) => ({ ...b }));
        const reversedBatchNos = new Set<string>();

        // 1. Reverse old purchase lines (without clamping yet so net edits preserve sales deductions)
        for (const line of prevLines) {
          const targetKey = line.batchNo.trim().toUpperCase();
          reversedBatchNos.add(targetKey);
          const existingIdx = nextBatches.findIndex(
            (b) => b.batchNo.trim().toUpperCase() === targetKey
          );
          if (existingIdx >= 0) {
            const existing = nextBatches[existingIdx];
            nextBatches[existingIdx] = {
              ...existing,
              qty: existing.qty - line.qty,
              freeQty: existing.freeQty - line.freeQty,
              updatedAt: now,
            };
          }
        }

        // 2. Apply new purchase lines
        const appliedBatchNos = new Set<string>();
        for (const line of nextLines) {
          const targetKey = line.batchNo.trim().toUpperCase();
          appliedBatchNos.add(targetKey);
          const existingIdx = nextBatches.findIndex(
            (b) => b.batchNo.trim().toUpperCase() === targetKey
          );
          if (existingIdx >= 0) {
            const existing = nextBatches[existingIdx];
            nextBatches[existingIdx] = {
              ...existing,
              batchNo: targetKey,
              qty: existing.qty + line.qty,
              freeQty: existing.freeQty + line.freeQty,
              purchaseRate: line.purchaseRate || existing.purchaseRate,
              ptr: line.ptr || existing.ptr,
              pts: line.ptr ? +(line.ptr * 0.9).toFixed(2) : existing.pts,
              mrp: line.mrp || existing.mrp,
              expiry: line.expiry || existing.expiry,
              updatedAt: now,
            };
          } else {
            nextBatches.push({
              id: generateId('bat'),
              itemId: itm.id,
              batchNo: targetKey,
              expiry: line.expiry,
              qty: line.qty,
              freeQty: line.freeQty,
              mrp: line.mrp,
              ptr: line.ptr,
              pts: +(line.ptr * 0.9).toFixed(2),
              purchaseRate: line.purchaseRate,
              updatedAt: now,
            });
          }
        }

        // 3. Normalize stock (carry overflow between qty & freeQty, clamp >= 0) and prune empty unreferenced batches
        const otherPurchaseBatchNos = new Set<string>();
        for (const p of otherPurchases) {
          for (const pl of p.lines) {
            if (pl.itemId === itm.id) {
              otherPurchaseBatchNos.add(pl.batchNo.trim().toUpperCase());
            }
          }
        }

        const cleanedBatches: Batch[] = [];
        for (const bat of nextBatches) {
          const key = bat.batchNo.trim().toUpperCase();
          let finalQty = bat.qty;
          let finalFree = bat.freeQty;
          if (finalQty < 0 && finalFree > 0) {
            finalFree += finalQty;
            finalQty = 0;
          }
          if (finalFree < 0 && finalQty > 0) {
            finalQty += finalFree;
            finalFree = 0;
          }
          finalQty = Math.max(0, finalQty);
          finalFree = Math.max(0, finalFree);

          const wasReversedOnly =
            reversedBatchNos.has(key) &&
            !appliedBatchNos.has(key) &&
            !otherPurchaseBatchNos.has(key) &&
            !saleBatchIds.has(bat.id);

          if (wasReversedOnly && finalQty === 0 && finalFree === 0) {
            continue;
          }

          cleanedBatches.push({
            ...bat,
            qty: finalQty,
            freeQty: finalFree,
          });
        }

        const lastLine = nextLines[nextLines.length - 1];
        const updatedPacking = lastLine?.packing || itm.packing;
        const updatedHsn = lastLine?.hsn || itm.hsn;
        const updatedGstRate =
          lastLine?.gstRate !== undefined
            ? (lastLine.gstRate as 0 | 5 | 12 | 18 | 28)
            : itm.gstRate;

        return {
          ...itm,
          packing: updatedPacking,
          hsn: updatedHsn,
          gstRate: updatedGstRate,
          batches: cleanedBatches,
          updatedAt: now,
        };
      });
    },
    []
  );

  const handleSavePurchase = useCallback(
    (purchase: PurchaseBill) => {
      const now = new Date().toISOString();
      commitDatabase((prev) => {
        const updatedItems = reconcileItemsForPurchaseChange(
          prev.items,
          [],
          purchase.lines,
          prev.sales,
          prev.purchases,
          now
        );
        return {
          ...prev,
          items: updatedItems,
          purchases: [purchase, ...prev.purchases],
        };
      });
    },
    [commitDatabase, reconcileItemsForPurchaseChange]
  );

  const handleUpdatePurchase = useCallback(
    (updatedPurchase: PurchaseBill) => {
      const now = new Date().toISOString();
      commitDatabase((prev) => {
        const existing = prev.purchases.find((p) => p.id === updatedPurchase.id);
        if (!existing) return prev;

        const otherPurchases = prev.purchases.filter(
          (p) => p.id !== updatedPurchase.id
        );
        const updatedItems = reconcileItemsForPurchaseChange(
          prev.items,
          existing.lines,
          updatedPurchase.lines,
          prev.sales,
          otherPurchases,
          now
        );

        return {
          ...prev,
          items: updatedItems,
          purchases: prev.purchases.map((p) =>
            p.id === updatedPurchase.id ? { ...updatedPurchase, updatedAt: now } : p
          ),
          vouchers: prev.vouchers.map((v) =>
            v.linkedBillId === updatedPurchase.id
              ? { ...v, linkedBillNo: updatedPurchase.supplierBillNo, updatedAt: now }
              : v
          ),
        };
      });
    },
    [commitDatabase, reconcileItemsForPurchaseChange]
  );

  const handleDeletePurchase = useCallback(
    (purchaseId: string) => {
      const now = new Date().toISOString();
      commitDatabase((prev) => {
        const existing = prev.purchases.find((p) => p.id === purchaseId);
        if (!existing) return prev;

        const remainingPurchases = prev.purchases.filter((p) => p.id !== purchaseId);
        const updatedItems = reconcileItemsForPurchaseChange(
          prev.items,
          existing.lines,
          [],
          prev.sales,
          remainingPurchases,
          now
        );

        return {
          ...prev,
          items: updatedItems,
          purchases: remainingPurchases,
          vouchers: prev.vouchers.map((v) =>
            v.linkedBillId === purchaseId
              ? {
                  ...v,
                  linkedBillId: undefined,
                  linkedBillNo: undefined,
                  linkedBillKind: undefined,
                  updatedAt: now,
                }
              : v
          ),
          deleted: [
            ...prev.deleted,
            { id: purchaseId, collection: 'purchases', deletedAt: now },
          ],
        };
      });
    },
    [commitDatabase, reconcileItemsForPurchaseChange]
  );

  const handleAddItem = useCallback(
    (item: Item) => {
      commitDatabase((prev) => ({
        ...prev,
        items: [item, ...prev.items],
      }));
    },
    [commitDatabase]
  );

  const handleUpdateItem = useCallback(
    (updated: Item) => {
      const now = new Date().toISOString();
      commitDatabase((prev) => ({
        ...prev,
        items: prev.items.map((itm) =>
          itm.id === updated.id ? { ...updated, updatedAt: now } : itm
        ),
      }));
    },
    [commitDatabase]
  );

  const handleAddBatch = useCallback(
    (itemId: string, batch: Batch) => {
      const now = new Date().toISOString();
      commitDatabase((prev) => ({
        ...prev,
        items: prev.items.map((itm) =>
          itm.id === itemId
            ? { ...itm, batches: [batch, ...itm.batches], updatedAt: now }
            : itm
        ),
      }));
    },
    [commitDatabase]
  );

  const handleDeleteItem = useCallback(
    (itemId: string) => {
      const now = new Date().toISOString();
      commitDatabase((prev) => ({
        ...prev,
        items: prev.items.filter((i) => i.id !== itemId),
        deleted: [
          ...prev.deleted,
          { id: itemId, collection: 'items', deletedAt: now },
        ],
      }));
    },
    [commitDatabase]
  );

  const handleWriteOffBatchQty = useCallback(
    (payload: {
      itemId: string;
      batchId: string;
      date: string;
      reason: WriteOffReason;
      qtyToRemove: number;
      freeQtyToRemove: number;
      removeBatchIfZero: boolean;
      notes: string;
    }): StockWriteOff | null => {
      if (!db) return null;
      const item = db.items.find((i) => i.id === payload.itemId);
      if (!item) return null;
      const batch = item.batches.find((b) => b.id === payload.batchId);
      if (!batch) return null;

      const qtyRemove = Math.max(0, Math.min(batch.qty, Math.round(payload.qtyToRemove) || 0));
      const freeRemove = Math.max(
        0,
        Math.min(batch.freeQty, Math.round(payload.freeQtyToRemove) || 0)
      );
      if (qtyRemove <= 0 && freeRemove <= 0) return null;

      const remainingQty = Math.max(0, batch.qty - qtyRemove);
      const remainingFreeQty = Math.max(0, batch.freeQty - freeRemove);
      const shouldDropBatch =
        payload.removeBatchIfZero && remainingQty === 0 && remainingFreeQty === 0;
      const now = new Date().toISOString();

      const entry: StockWriteOff = {
        id: generateId('wo'),
        refNo: generateNextWriteOffRefNo(db.writeOffs || []),
        date: payload.date,
        actionType: shouldDropBatch ? 'delete-batch' : 'partial-qty',
        reason: payload.reason,
        itemId: item.id,
        itemName: item.name,
        company: item.company,
        packing: item.packing,
        hsn: item.hsn,
        batchId: batch.id,
        batchNo: batch.batchNo,
        expiry: batch.expiry,
        prevQty: batch.qty,
        prevFreeQty: batch.freeQty,
        qtyWrittenOff: qtyRemove,
        freeQtyWrittenOff: freeRemove,
        totalQtyWrittenOff: qtyRemove + freeRemove,
        remainingQty,
        remainingFreeQty,
        purchaseRate: batch.purchaseRate,
        ptr: batch.ptr,
        mrp: batch.mrp,
        lossPurchaseValue: +(qtyRemove * batch.purchaseRate).toFixed(2),
        lossPtrValue: +(qtyRemove * batch.ptr).toFixed(2),
        lossMrpValue: +(qtyRemove * batch.mrp).toFixed(2),
        notes: payload.notes.trim(),
        createdAt: now,
        updatedAt: now,
      };

      commitDatabase((prev) => ({
        ...prev,
        items: prev.items.map((itm) => {
          if (itm.id !== payload.itemId) return itm;
          const nextBatches = shouldDropBatch
            ? itm.batches.filter((b) => b.id !== payload.batchId)
            : itm.batches.map((b) =>
                b.id === payload.batchId
                  ? {
                      ...b,
                      qty: Math.max(0, b.qty - qtyRemove),
                      freeQty: Math.max(0, b.freeQty - freeRemove),
                      updatedAt: now,
                    }
                  : b
              );
          return { ...itm, batches: nextBatches, updatedAt: now };
        }),
        writeOffs: [entry, ...(prev.writeOffs || [])],
      }));

      return entry;
    },
    [db, commitDatabase]
  );

  const handleDeleteBatchWriteOff = useCallback(
    (payload: {
      itemId: string;
      batchId: string;
      date: string;
      reason: WriteOffReason;
      notes: string;
    }): StockWriteOff | null => {
      if (!db) return null;
      const item = db.items.find((i) => i.id === payload.itemId);
      if (!item) return null;
      const batch = item.batches.find((b) => b.id === payload.batchId);
      if (!batch) return null;

      const now = new Date().toISOString();
      const entry: StockWriteOff = {
        id: generateId('wo'),
        refNo: generateNextWriteOffRefNo(db.writeOffs || []),
        date: payload.date,
        actionType: 'delete-batch',
        reason: payload.reason,
        itemId: item.id,
        itemName: item.name,
        company: item.company,
        packing: item.packing,
        hsn: item.hsn,
        batchId: batch.id,
        batchNo: batch.batchNo,
        expiry: batch.expiry,
        prevQty: batch.qty,
        prevFreeQty: batch.freeQty,
        qtyWrittenOff: batch.qty,
        freeQtyWrittenOff: batch.freeQty,
        totalQtyWrittenOff: batch.qty + batch.freeQty,
        remainingQty: 0,
        remainingFreeQty: 0,
        purchaseRate: batch.purchaseRate,
        ptr: batch.ptr,
        mrp: batch.mrp,
        lossPurchaseValue: +(batch.qty * batch.purchaseRate).toFixed(2),
        lossPtrValue: +(batch.qty * batch.ptr).toFixed(2),
        lossMrpValue: +(batch.qty * batch.mrp).toFixed(2),
        notes: payload.notes.trim(),
        createdAt: now,
        updatedAt: now,
      };

      commitDatabase((prev) => ({
        ...prev,
        items: prev.items.map((itm) =>
          itm.id === payload.itemId
            ? {
                ...itm,
                batches: itm.batches.filter((b) => b.id !== payload.batchId),
                updatedAt: now,
              }
            : itm
        ),
        writeOffs: [entry, ...(prev.writeOffs || [])],
      }));

      return entry;
    },
    [db, commitDatabase]
  );

  const handleDeleteProductWriteOff = useCallback(
    (payload: {
      itemId: string;
      date: string;
      reason: WriteOffReason;
      notes: string;
    }): StockWriteOff[] => {
      if (!db) return [];
      const item = db.items.find((i) => i.id === payload.itemId);
      if (!item) return [];

      const now = new Date().toISOString();
      const existingWriteOffs = db.writeOffs || [];
      const created: StockWriteOff[] = [];

      if (item.batches.length === 0) {
        created.push({
          id: generateId('wo'),
          refNo: generateNextWriteOffRefNo(existingWriteOffs),
          date: payload.date,
          actionType: 'delete-product',
          reason: payload.reason,
          itemId: item.id,
          itemName: item.name,
          company: item.company,
          packing: item.packing,
          hsn: item.hsn,
          batchId: '-',
          batchNo: '-',
          expiry: '',
          prevQty: 0,
          prevFreeQty: 0,
          qtyWrittenOff: 0,
          freeQtyWrittenOff: 0,
          totalQtyWrittenOff: 0,
          remainingQty: 0,
          remainingFreeQty: 0,
          purchaseRate: 0,
          ptr: 0,
          mrp: 0,
          lossPurchaseValue: 0,
          lossPtrValue: 0,
          lossMrpValue: 0,
          notes: payload.notes.trim(),
          createdAt: now,
          updatedAt: now,
        });
      } else {
        for (const batch of item.batches) {
          created.push({
            id: generateId('wo'),
            refNo: generateNextWriteOffRefNo([...existingWriteOffs, ...created]),
            date: payload.date,
            actionType: 'delete-product',
            reason: payload.reason,
            itemId: item.id,
            itemName: item.name,
            company: item.company,
            packing: item.packing,
            hsn: item.hsn,
            batchId: batch.id,
            batchNo: batch.batchNo,
            expiry: batch.expiry,
            prevQty: batch.qty,
            prevFreeQty: batch.freeQty,
            qtyWrittenOff: batch.qty,
            freeQtyWrittenOff: batch.freeQty,
            totalQtyWrittenOff: batch.qty + batch.freeQty,
            remainingQty: 0,
            remainingFreeQty: 0,
            purchaseRate: batch.purchaseRate,
            ptr: batch.ptr,
            mrp: batch.mrp,
            lossPurchaseValue: +(batch.qty * batch.purchaseRate).toFixed(2),
            lossPtrValue: +(batch.qty * batch.ptr).toFixed(2),
            lossMrpValue: +(batch.qty * batch.mrp).toFixed(2),
            notes: payload.notes.trim(),
            createdAt: now,
            updatedAt: now,
          });
        }
      }

      commitDatabase((prev) => ({
        ...prev,
        items: prev.items.filter((i) => i.id !== payload.itemId),
        writeOffs: [...created, ...(prev.writeOffs || [])],
        deleted: [
          ...prev.deleted,
          { id: payload.itemId, collection: 'items', deletedAt: now },
        ],
      }));

      return created;
    },
    [db, commitDatabase]
  );

  const handleUpdateWriteOff = useCallback(
    (payload: {
      id: string;
      date: string;
      reason: WriteOffReason;
      qtyWrittenOff: number;
      freeQtyWrittenOff: number;
      notes: string;
    }): StockWriteOff | null => {
      if (!db) return null;
      const existing = (db.writeOffs || []).find((w) => w.id === payload.id);
      if (!existing) return null;

      const now = new Date().toISOString();
      const canAdjustStock = existing.actionType === 'partial-qty';
      const targetItem = db.items.find((i) => i.id === existing.itemId);
      const targetBatch = targetItem?.batches.find((b) => b.id === existing.batchId);

      let nextQtyWrittenOff = existing.qtyWrittenOff;
      let nextFreeWrittenOff = existing.freeQtyWrittenOff;
      let nextRemainingQty = existing.remainingQty;
      let nextRemainingFreeQty = existing.remainingFreeQty;
      let deltaPur = 0;
      let deltaFree = 0;

      if (canAdjustStock && targetBatch) {
        const cleanQty = Math.max(0, Math.round(payload.qtyWrittenOff) || 0);
        const cleanFree = Math.max(0, Math.round(payload.freeQtyWrittenOff) || 0);
        deltaPur = cleanQty - existing.qtyWrittenOff;
        deltaFree = cleanFree - existing.freeQtyWrittenOff;

        if (targetBatch.qty - deltaPur < 0 || targetBatch.freeQty - deltaFree < 0) {
          return null;
        }
        nextQtyWrittenOff = cleanQty;
        nextFreeWrittenOff = cleanFree;
        nextRemainingQty = targetBatch.qty - deltaPur;
        nextRemainingFreeQty = targetBatch.freeQty - deltaFree;
      }

      const updated: StockWriteOff = {
        ...existing,
        date: payload.date,
        reason: payload.reason,
        qtyWrittenOff: nextQtyWrittenOff,
        freeQtyWrittenOff: nextFreeWrittenOff,
        totalQtyWrittenOff: nextQtyWrittenOff + nextFreeWrittenOff,
        remainingQty: nextRemainingQty,
        remainingFreeQty: nextRemainingFreeQty,
        lossPurchaseValue: +(nextQtyWrittenOff * existing.purchaseRate).toFixed(2),
        lossPtrValue: +(nextQtyWrittenOff * existing.ptr).toFixed(2),
        lossMrpValue: +(nextQtyWrittenOff * existing.mrp).toFixed(2),
        notes: payload.notes.trim(),
        updatedAt: now,
      };

      commitDatabase((prev) => ({
        ...prev,
        items:
          canAdjustStock && targetBatch && (deltaPur !== 0 || deltaFree !== 0)
            ? prev.items.map((itm) =>
                itm.id === existing.itemId
                  ? {
                      ...itm,
                      batches: itm.batches.map((b) =>
                        b.id === existing.batchId
                          ? {
                              ...b,
                              qty: Math.max(0, b.qty - deltaPur),
                              freeQty: Math.max(0, b.freeQty - deltaFree),
                              updatedAt: now,
                            }
                          : b
                      ),
                      updatedAt: now,
                    }
                  : itm
              )
            : prev.items,
        writeOffs: (prev.writeOffs || []).map((w) => (w.id === existing.id ? updated : w)),
      }));

      return updated;
    },
    [db, commitDatabase]
  );

  const handleReverseWriteOff = useCallback(
    (writeOffId: string): boolean => {
      if (!db) return false;
      const entry = (db.writeOffs || []).find((w) => w.id === writeOffId);
      if (!entry) return false;
      const itemExists = db.items.some((i) => i.id === entry.itemId);
      if (!itemExists) return false;

      const now = new Date().toISOString();
      commitDatabase((prev) => ({
        ...prev,
        items: prev.items.map((itm) => {
          if (itm.id !== entry.itemId) return itm;
          const batchIdx = itm.batches.findIndex((b) => b.id === entry.batchId);
          if (batchIdx >= 0) {
            return {
              ...itm,
              batches: itm.batches.map((b) =>
                b.id === entry.batchId
                  ? {
                      ...b,
                      qty: b.qty + entry.qtyWrittenOff,
                      freeQty: b.freeQty + entry.freeQtyWrittenOff,
                      updatedAt: now,
                    }
                  : b
              ),
              updatedAt: now,
            };
          }
          // Recreate batch if it was deleted by this write-off
          if (entry.batchId && entry.batchId !== '-') {
            const restoredBatch: Batch = {
              id: entry.batchId,
              itemId: entry.itemId,
              batchNo: entry.batchNo,
              expiry: entry.expiry,
              qty: entry.qtyWrittenOff,
              freeQty: entry.freeQtyWrittenOff,
              mrp: entry.mrp,
              ptr: entry.ptr,
              pts: +(entry.ptr * 0.9).toFixed(2),
              purchaseRate: entry.purchaseRate,
              updatedAt: now,
            };
            return {
              ...itm,
              batches: [restoredBatch, ...itm.batches],
              updatedAt: now,
            };
          }
          return itm;
        }),
        writeOffs: (prev.writeOffs || []).filter((w) => w.id !== writeOffId),
        deleted: [
          ...prev.deleted,
          { id: writeOffId, collection: 'writeOffs', deletedAt: now },
        ],
      }));

      return true;
    },
    [db, commitDatabase]
  );

  const handleAddParty = useCallback(
    (party: Party) => {
      commitDatabase((prev) => ({
        ...prev,
        parties: [party, ...prev.parties],
      }));
    },
    [commitDatabase]
  );

  const handleUpdateParty = useCallback(
    (updatedParty: Party) => {
      const now = new Date().toISOString();
      commitDatabase((prev) => ({
        ...prev,
        parties: prev.parties.map((p) =>
          p.id === updatedParty.id ? { ...updatedParty, updatedAt: now } : p
        ),
        sales: prev.sales.map((s) =>
          s.partyId === updatedParty.id
            ? { ...s, partyName: updatedParty.name, updatedAt: now }
            : s
        ),
        purchases: prev.purchases.map((p) =>
          p.partyId === updatedParty.id
            ? { ...p, partyName: updatedParty.name, updatedAt: now }
            : p
        ),
        vouchers: prev.vouchers.map((v) =>
          v.partyId === updatedParty.id
            ? { ...v, partyName: updatedParty.name, updatedAt: now }
            : v
        ),
      }));
    },
    [commitDatabase]
  );

  const handleAddVoucher = useCallback(
    (voucher: LedgerVoucher) => {
      commitDatabase((prev) => ({
        ...prev,
        vouchers: [voucher, ...prev.vouchers],
      }));
    },
    [commitDatabase]
  );

  const handleUpdateVoucher = useCallback(
    (updatedVoucher: LedgerVoucher) => {
      const now = new Date().toISOString();
      commitDatabase((prev) => ({
        ...prev,
        vouchers: prev.vouchers.map((v) =>
          v.id === updatedVoucher.id ? { ...updatedVoucher, updatedAt: now } : v
        ),
      }));
    },
    [commitDatabase]
  );

  const handleDeleteVoucher = useCallback(
    (voucherId: string) => {
      const now = new Date().toISOString();
      commitDatabase((prev) => ({
        ...prev,
        vouchers: prev.vouchers.filter((v) => v.id !== voucherId),
        deleted: [
          ...prev.deleted,
          { id: voucherId, collection: 'vouchers', deletedAt: now },
        ],
      }));
    },
    [commitDatabase]
  );

  const handleReplaceDatabase = useCallback((nextDb: ErpDatabase) => {
    const stamped: ErpDatabase = {
      ...nextDb,
      lastModifiedAt: new Date().toISOString(),
    };
    setDb(stamped);
    void saveDatabase(stamped);
  }, []);

  const handleUpdateSyncMeta = useCallback((meta: SyncMetadata) => {
    setSyncMeta(meta);
    saveSyncMeta(meta);
  }, []);

  const handleUpdateCompany = useCallback(
    (company: CompanyProfile, deviceLabel: string) => {
      commitDatabase((prev) => ({
        ...prev,
        company,
        deviceLabel,
      }));
    },
    [commitDatabase]
  );

  const handleUpdateLowStockConfig = useCallback(
    (lowStockConfig: LowStockConfig) => {
      commitDatabase((prev) => ({
        ...prev,
        lowStockConfig,
      }));
    },
    [commitDatabase]
  );

  const handleUpdateItemMinStock = useCallback(
    (itemId: string, minStock: number) => {
      const now = new Date().toISOString();
      commitDatabase((prev) => ({
        ...prev,
        items: prev.items.map((itm) =>
          itm.id === itemId
            ? { ...itm, minStock: Math.max(0, minStock), updatedAt: now }
            : itm
        ),
      }));
    },
    [commitDatabase]
  );

  const handleReorderItem = useCallback((itemId: string, suggestedQty: number) => {
    setReorderDraft({
      itemId,
      suggestedQty: Math.max(1, suggestedQty),
      key: Date.now(),
    });
    setActiveView('purchase');
  }, []);

  const handleEditSaleFromInvoices = useCallback((invoiceId: string) => {
    setInvoicesInitialTab('customer');
    setEditSaleDraft({
      invoiceId,
      returnToInvoices: true,
      key: Date.now(),
    });
    setActiveView('billing');
  }, []);

  const handleEditPurchaseFromInvoices = useCallback((purchaseId: string) => {
    setInvoicesInitialTab('supplier');
    setEditPurchaseDraft({
      purchaseId,
      returnToInvoices: true,
      key: Date.now(),
    });
    setActiveView('purchase');
  }, []);

  const handleOpenMarkDamaged = useCallback(
    (target: { itemId: string; batchId?: string; batchNo?: string; reason?: WriteOffReason }) => {
      setWriteOffDraft({
        itemId: target.itemId,
        batchId: target.batchId,
        batchNo: target.batchNo,
        reason: target.reason ?? 'damaged',
        key: Date.now(),
      });
      setActiveView('expiry-damaged');
    },
    []
  );

  if (!db) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6 dark:bg-slate-950">
        <div className="space-y-3 text-center">
          <div className="mx-auto h-8 w-48 animate-pulse rounded bg-slate-200 dark:bg-slate-800" />
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Loading Karan Life Care Offline Ledger...
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <Sidebar
        activeView={activeView}
        onSelectView={setActiveView}
        company={db.company}
        mobileOpen={mobileNavOpen}
        onCloseMobile={() => setMobileNavOpen(false)}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar
          activeView={activeView}
          companyName={db.company.name}
          isGoogleConnected={hasDriveToken}
          lastSyncedAt={syncMeta.lastSyncedAt}
          theme={theme}
          onToggleTheme={toggleTheme}
          onOpenMobileNav={() => setMobileNavOpen(true)}
          onNewSaleBill={() => setActiveView('billing')}
          onOpenSync={() => setActiveView('sync')}
        />

        <main
          className={`${
            activeView === 'invoice-sheet' && !printInvoice ? '' : 'no-print '
          }flex-1 p-4 sm:p-6`}
        >
          <div className="mx-auto max-w-[1400px]">
            {activeView === 'dashboard' && (
              <DashboardView
                db={db}
                theme={theme}
                onSetTheme={setTheme}
                onNavigate={setActiveView}
                onPrintInvoice={setPrintInvoice}
                onUpdateLowStockConfig={handleUpdateLowStockConfig}
                onUpdateItemMinStock={handleUpdateItemMinStock}
                onReorderItem={handleReorderItem}
              />
            )}
            {activeView === 'billing' && (
              <SaleBillingView
                db={db}
                initialEditInvoice={editSaleDraft}
                onConsumeEditInvoice={() => setEditSaleDraft(null)}
                onReturnToInvoices={() => setActiveView('invoices')}
                onSaveInvoice={handleSaveInvoice}
                onUpdateInvoice={handleUpdateInvoice}
                onDeleteInvoice={handleDeleteInvoice}
                onPrintInvoice={setPrintInvoice}
              />
            )}
            {activeView === 'invoices' && (
              <InvoicesView
                db={db}
                initialTab={invoicesInitialTab}
                onPrintInvoice={setPrintInvoice}
                onEditSaleInvoice={handleEditSaleFromInvoices}
                onEditPurchaseBill={handleEditPurchaseFromInvoices}
                onMarkDamaged={handleOpenMarkDamaged}
              />
            )}
            {activeView === 'invoice-sheet' && (
              <A4InvoiceGalleryView
                db={db}
                initialInvoiceId={a4SheetInvoiceId}
                onNewSaleBill={() => setActiveView('billing')}
              />
            )}
            {activeView === 'purchase' && (
              <PurchaseEntryView
                db={db}
                initialReorder={reorderDraft}
                onConsumeReorder={() => setReorderDraft(null)}
                initialEditPurchase={editPurchaseDraft}
                onConsumeEditPurchase={() => setEditPurchaseDraft(null)}
                onReturnToInvoices={() => setActiveView('invoices')}
                onAddItem={handleAddItem}
                onUpdateItem={handleUpdateItem}
                onSavePurchase={handleSavePurchase}
                onUpdatePurchase={handleUpdatePurchase}
                onDeletePurchase={handleDeletePurchase}
                onMarkDamaged={handleOpenMarkDamaged}
              />
            )}
            {activeView === 'inventory' && (
              <InventoryView
                db={db}
                onAddItem={handleAddItem}
                onUpdateItem={handleUpdateItem}
                onAddBatch={handleAddBatch}
                onDeleteItem={handleDeleteItem}
                onMarkDamaged={handleOpenMarkDamaged}
              />
            )}
            {activeView === 'expiry-damaged' && (
              <ExpiryDamagedView
                db={db}
                initialTarget={writeOffDraft}
                onConsumeInitialTarget={() => setWriteOffDraft(null)}
                onWriteOffBatchQty={handleWriteOffBatchQty}
                onDeleteBatchWriteOff={handleDeleteBatchWriteOff}
                onDeleteProductWriteOff={handleDeleteProductWriteOff}
                onUpdateWriteOff={handleUpdateWriteOff}
                onReverseWriteOff={handleReverseWriteOff}
              />
            )}
            {activeView === 'stock-statement' && <StockSalesStatementView db={db} />}
            {activeView === 'parties' && (
              <PartiesLedgerView
                db={db}
                onAddParty={handleAddParty}
                onUpdateParty={handleUpdateParty}
                onAddVoucher={handleAddVoucher}
                onUpdateVoucher={handleUpdateVoucher}
                onDeleteVoucher={handleDeleteVoucher}
              />
            )}
            {activeView === 'payables-receivables' && (
              <PayablesReceivablesView
                db={db}
                onAddVoucher={handleAddVoucher}
                onUpdateVoucher={handleUpdateVoucher}
                onDeleteVoucher={handleDeleteVoucher}
              />
            )}
            {activeView === 'reports' && (
              <ReportsView
                db={db}
                onOpenA4Sheet={(invoiceId) => {
                  setA4SheetInvoiceId(invoiceId);
                  setActiveView('invoice-sheet');
                }}
              />
            )}
            {activeView === 'sync' && (
              <SyncAndBackupView
                db={db}
                user={authUser}
                hasToken={hasDriveToken}
                syncMeta={syncMeta}
                onAuthSuccess={(user) => {
                  setAuthUser(user);
                  setHasDriveToken(true);
                }}
                onAuthCleared={() => {
                  setAuthUser(null);
                  setHasDriveToken(false);
                }}
                onReplaceDatabase={handleReplaceDatabase}
                onUpdateSyncMeta={handleUpdateSyncMeta}
                onUpdateCompany={handleUpdateCompany}
              />
            )}
          </div>
        </main>
      </div>

      {/* GST Invoice Print Modal */}
      <InvoicePrintModal
        invoice={printInvoice}
        company={db.company}
        parties={db.parties}
        items={db.items}
        onClose={() => setPrintInvoice(null)}
      />

      {/* Offline Connectivity Indicator */}
      {!isOnline && (
        <div className="no-print fixed bottom-4 left-4 z-40 flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900 shadow-md">
          <WifiOff className="h-4 w-4 text-amber-700" />
          <span>Offline Mode · Data saved locally</span>
        </div>
      )}
    </div>
  );
}
