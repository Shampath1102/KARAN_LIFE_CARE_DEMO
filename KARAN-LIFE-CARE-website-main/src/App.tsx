/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useState } from 'react';
import { User } from 'firebase/auth';
import { WifiOff } from 'lucide-react';
import { A4InvoiceGalleryView } from './components/A4InvoiceGalleryView';
import { DashboardView } from './components/DashboardView';
import { InventoryView } from './components/InventoryView';
import { InvoicePrintModal } from './components/InvoicePrintModal';
import { InvoicesView } from './components/InvoicesView';
import { PartiesLedgerView } from './components/PartiesLedgerView';
import { PurchaseEntryView, ReorderDraft } from './components/PurchaseEntryView';
import { ReportsView } from './components/ReportsView';
import { SaleBillingView } from './components/SaleBillingView';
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
  SaleInvoice,
  ViewId,
} from './types/erp';
import { generateId } from './utils/formatters';

export default function App() {
  const [db, setDb] = useState<ErpDatabase | null>(null);
  const [activeView, setActiveView] = useState<ViewId>('dashboard');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [printInvoice, setPrintInvoice] = useState<SaleInvoice | null>(null);
  const [a4SheetInvoiceId, setA4SheetInvoiceId] = useState<string | null>(null);
  const [reorderDraft, setReorderDraft] = useState<ReorderDraft | null>(null);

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
        h: 'stock-statement',
        l: 'parties',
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

  const handleSaveInvoice = useCallback(
    (invoice: SaleInvoice) => {
      const now = new Date().toISOString();
      commitDatabase((prev) => {
        const direction = invoice.billType === 'credit-note' ? 1 : -1;
        const updatedItems = prev.items.map((itm) => {
          const matchingLines = invoice.lines.filter((l) => l.itemId === itm.id);
          if (matchingLines.length === 0) return itm;
          const updatedBatches = itm.batches.map((bat) => {
            const lineMatch = matchingLines.filter((l) => l.batchId === bat.id);
            if (lineMatch.length === 0) return bat;
            const totalQty = lineMatch.reduce((s, l) => s + l.qty, 0);
            const totalFree = lineMatch.reduce((s, l) => s + l.freeQty, 0);
            if (direction > 0) {
              return {
                ...bat,
                qty: bat.qty + totalQty,
                freeQty: bat.freeQty + totalFree,
                updatedAt: now,
              };
            }
            // Deduct within combined Closing Stock (bat.qty + bat.freeQty), carrying overflow cleanly
            let nextQty = bat.qty;
            let nextFree = bat.freeQty;
            if (totalQty <= nextQty) {
              nextQty -= totalQty;
            } else {
              const overflowQty = totalQty - nextQty;
              nextQty = 0;
              nextFree = Math.max(0, nextFree - overflowQty);
            }
            if (totalFree <= nextFree) {
              nextFree -= totalFree;
            } else {
              const overflowFree = totalFree - nextFree;
              nextFree = 0;
              nextQty = Math.max(0, nextQty - overflowFree);
            }
            return {
              ...bat,
              qty: nextQty,
              freeQty: nextFree,
              updatedAt: now,
            };
          });
          return { ...itm, batches: updatedBatches, updatedAt: now };
        });

        return {
          ...prev,
          items: updatedItems,
          sales: [invoice, ...prev.sales],
        };
      });
    },
    [commitDatabase]
  );

  const handleDeleteInvoice = useCallback(
    (invoiceId: string) => {
      const now = new Date().toISOString();
      commitDatabase((prev) => {
        const target = prev.sales.find((s) => s.id === invoiceId);
        if (!target) return prev;

        const direction = target.billType === 'credit-note' ? -1 : 1;
        const updatedItems = prev.items.map((itm) => {
          const matchingLines = target.lines.filter((l) => l.itemId === itm.id);
          if (matchingLines.length === 0) return itm;
          const updatedBatches = itm.batches.map((bat) => {
            const lineMatch = matchingLines.filter((l) => l.batchId === bat.id);
            if (lineMatch.length === 0) return bat;
            const totalQty = lineMatch.reduce((s, l) => s + l.qty, 0);
            const totalFree = lineMatch.reduce((s, l) => s + l.freeQty, 0);
            if (direction > 0) {
              return {
                ...bat,
                qty: bat.qty + totalQty,
                freeQty: bat.freeQty + totalFree,
                updatedAt: now,
              };
            }
            let nextQty = bat.qty;
            let nextFree = bat.freeQty;
            if (totalQty <= nextQty) {
              nextQty -= totalQty;
            } else {
              const overflowQty = totalQty - nextQty;
              nextQty = 0;
              nextFree = Math.max(0, nextFree - overflowQty);
            }
            if (totalFree <= nextFree) {
              nextFree -= totalFree;
            } else {
              const overflowFree = totalFree - nextFree;
              nextFree = 0;
              nextQty = Math.max(0, nextQty - overflowFree);
            }
            return {
              ...bat,
              qty: nextQty,
              freeQty: nextFree,
              updatedAt: now,
            };
          });
          return { ...itm, batches: updatedBatches, updatedAt: now };
        });

        return {
          ...prev,
          items: updatedItems,
          sales: prev.sales.filter((s) => s.id !== invoiceId),
          deleted: [
            ...prev.deleted,
            { id: invoiceId, collection: 'sales', deletedAt: now },
          ],
        };
      });
    },
    [commitDatabase]
  );

  const handleSavePurchase = useCallback(
    (purchase: PurchaseBill) => {
      const now = new Date().toISOString();
      commitDatabase((prev) => {
        const updatedItems = prev.items.map((itm) => {
          const matchingLines = purchase.lines.filter((l) => l.itemId === itm.id);
          if (matchingLines.length === 0) return itm;

          let nextBatches = [...itm.batches];
          for (const line of matchingLines) {
            const existingIdx = nextBatches.findIndex(
              (b) => b.batchNo.toUpperCase() === line.batchNo.toUpperCase()
            );
            if (existingIdx >= 0) {
              const existing = nextBatches[existingIdx];
              nextBatches[existingIdx] = {
                ...existing,
                qty: existing.qty + line.qty,
                freeQty: existing.freeQty + line.freeQty,
                purchaseRate: line.purchaseRate || existing.purchaseRate,
                ptr: line.ptr || existing.ptr,
                mrp: line.mrp || existing.mrp,
                expiry: line.expiry || existing.expiry,
                updatedAt: now,
              };
            } else {
              nextBatches.push({
                id: generateId('bat'),
                itemId: itm.id,
                batchNo: line.batchNo,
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
          const lastLine = matchingLines[matchingLines.length - 1];
          const updatedPacking = lastLine?.packing || itm.packing;
          const updatedHsn = lastLine?.hsn || itm.hsn;
          const updatedGstRate =
            (lastLine?.gstRate as 0 | 5 | 12 | 18 | 28) ?? itm.gstRate;
          return {
            ...itm,
            packing: updatedPacking,
            hsn: updatedHsn,
            gstRate: updatedGstRate,
            batches: nextBatches,
            updatedAt: now,
          };
        });

        return {
          ...prev,
          items: updatedItems,
          purchases: [purchase, ...prev.purchases],
        };
      });
    },
    [commitDatabase]
  );

  const handleDeletePurchase = useCallback(
    (purchaseId: string) => {
      const now = new Date().toISOString();
      commitDatabase((prev) => ({
        ...prev,
        purchases: prev.purchases.filter((p) => p.id !== purchaseId),
        deleted: [
          ...prev.deleted,
          { id: purchaseId, collection: 'purchases', deletedAt: now },
        ],
      }));
    },
    [commitDatabase]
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

  const handleAddParty = useCallback(
    (party: Party) => {
      commitDatabase((prev) => ({
        ...prev,
        parties: [party, ...prev.parties],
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
                onSaveInvoice={handleSaveInvoice}
                onDeleteInvoice={handleDeleteInvoice}
                onPrintInvoice={setPrintInvoice}
              />
            )}
            {activeView === 'invoices' && (
              <InvoicesView db={db} onPrintInvoice={setPrintInvoice} />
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
                onAddItem={handleAddItem}
                onUpdateItem={handleUpdateItem}
                onSavePurchase={handleSavePurchase}
                onDeletePurchase={handleDeletePurchase}
              />
            )}
            {activeView === 'inventory' && (
              <InventoryView
                db={db}
                onAddItem={handleAddItem}
                onUpdateItem={handleUpdateItem}
                onAddBatch={handleAddBatch}
                onDeleteItem={handleDeleteItem}
              />
            )}
            {activeView === 'stock-statement' && <StockSalesStatementView db={db} />}
            {activeView === 'parties' && (
              <PartiesLedgerView
                db={db}
                onAddParty={handleAddParty}
                onAddVoucher={handleAddVoucher}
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
