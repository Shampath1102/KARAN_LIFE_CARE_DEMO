import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  BarChart3,
  BookOpen,
  CheckCircle2,
  ClipboardList,
  CloudCog,
  Copy,
  Download,
  FileCode2,
  FilePlus2,
  FileText,
  MessageCircle,
  Minus,
  Moon,
  Package,
  PackageX,
  Plus,
  Printer,
  ShoppingBag,
  ShoppingCart,
  SlidersHorizontal,
  Sun,
  Users,
  Wallet,
} from 'lucide-react';
import { AppTheme } from '../hooks/useTheme';
import { exportFullBackupPdf, exportFullCsvBundle } from '../services/pdfBackupExport';
import { downloadPortableHtmlErp } from '../services/portableHtmlExport';
import { downloadSoftwareGuidebookPdf } from '../services/userGuidePdfExport';
import { ErpDatabase, LowStockConfig, SaleInvoice, ViewId } from '../types/erp';
import {
  computePartyBalance,
  formatDateDisplay,
  formatExpiryDisplay,
  formatINR,
  getExpiryStatus,
  getItemSaleableStock,
  getPurchaseBillPaymentSummary,
  getSaleBillPaymentSummary,
  getTodayIso,
} from '../utils/formatters';

interface DashboardViewProps {
  db: ErpDatabase;
  theme: AppTheme;
  onSetTheme: (theme: AppTheme) => void;
  onNavigate: (view: ViewId) => void;
  onPrintInvoice: (invoice: SaleInvoice) => void;
  onUpdateLowStockConfig: (config: LowStockConfig) => void;
  onUpdateItemMinStock: (itemId: string, minStock: number) => void;
  onReorderItem: (itemId: string, suggestedQty: number) => void;
}

const THRESHOLD_PRESETS = [25, 50, 100, 150, 200] as const;

export const DashboardView: React.FC<DashboardViewProps> = ({
  db,
  theme,
  onSetTheme,
  onNavigate,
  onPrintInvoice,
  onUpdateLowStockConfig,
  onUpdateItemMinStock,
  onReorderItem,
}) => {
  const [downloadingHtml, setDownloadingHtml] = useState(false);
  const [copiedOrder, setCopiedOrder] = useState(false);
  const today = getTodayIso();

  const lowStockConfig: LowStockConfig = db.lowStockConfig ?? {
    mode: 'item-min',
    customThreshold: 50,
    updatedAt: '',
  };

  const setThresholdMode = (mode: 'item-min' | 'custom') => {
    onUpdateLowStockConfig({
      mode,
      customThreshold: Math.max(1, lowStockConfig.customThreshold || 50),
      updatedAt: new Date().toISOString(),
    });
  };

  const setCustomThreshold = (val: number) => {
    const clean = Math.max(0, Math.min(100000, Math.round(val) || 0));
    onUpdateLowStockConfig({
      mode: 'custom',
      customThreshold: clean,
      updatedAt: new Date().toISOString(),
    });
  };

  const todaysSales = db.sales
    .filter((s) => s.date === today && s.billType !== 'credit-note')
    .reduce((sum, s) => sum + s.grandTotal, 0);

  const totalSalesAll = db.sales
    .filter((s) => s.billType !== 'credit-note')
    .reduce((sum, s) => sum + s.grandTotal, 0);

  const totalReceivables = db.parties
    .filter((p) => p.type === 'customer')
    .reduce(
      (sum, p) => sum + Math.max(0, computePartyBalance(p, db.sales, db.purchases, db.vouchers)),
      0
    );

  const totalPayables = db.parties
    .filter((p) => p.type === 'supplier')
    .reduce(
      (sum, p) => sum + Math.max(0, computePartyBalance(p, db.sales, db.purchases, db.vouchers)),
      0
    );

  const pendingSaleBillCount = db.sales.filter(
    (s) => s.billType !== 'credit-note' && getSaleBillPaymentSummary(s, db.vouchers).dueAmount > 0.01
  ).length;

  const pendingPurchaseBillCount = db.purchases.filter(
    (p) => getPurchaseBillPaymentSummary(p, db.vouchers).dueAmount > 0.01
  ).length;

  const stockPtrValue = db.items.reduce(
    (sum, itm) =>
      sum + itm.batches.reduce((bSum, b) => bSum + b.qty * b.ptr, 0),
    0
  );

  // Near-expiry or expired batches
  const expiryAlerts = db.items.flatMap((itm) =>
    itm.batches
      .filter((b) => b.qty + (b.freeQty || 0) > 0)
      .map((b) => ({
        itemName: itm.name,
        batchNo: b.batchNo,
        expiry: b.expiry,
        qty: b.qty + (b.freeQty || 0),
        status: getExpiryStatus(b.expiry),
      }))
      .filter((x) => x.status !== 'ok')
  );

  // Low stock items evaluated against active user-defined threshold
  const lowStockRows = useMemo(() => {
    return db.items
      .map((itm) => {
        const currentStock = getItemSaleableStock(itm);
        const threshold =
          lowStockConfig.mode === 'custom'
            ? lowStockConfig.customThreshold
            : itm.minStock;
        const deficit = Math.max(0, threshold - currentStock);
        const suggestedReorder = Math.max(10, deficit);
        const ratio = threshold > 0 ? currentStock / threshold : 1;
        return {
          item: itm,
          currentStock,
          threshold,
          deficit,
          suggestedReorder,
          ratio,
        };
      })
      .filter((row) => row.currentStock < row.threshold)
      .sort((a, b) => a.ratio - b.ratio || b.deficit - a.deficit);
  }, [db.items, lowStockConfig.mode, lowStockConfig.customThreshold]);

  const whatsappReorderUrl = useMemo(() => {
    if (lowStockRows.length === 0) return '';
    const lines = lowStockRows.map(
      (r, idx) =>
        `${idx + 1}. ${r.item.name} (${r.item.packing}) — Stock: ${r.currentStock}, Order Qty: ${r.suggestedReorder}`
    );
    const msg = `*${db.company.name} — REORDER LIST*\nDate: ${formatDateDisplay(today)}\n\nPlease supply the following low-stock items:\n${lines.join('\n')}\n\nThank you,\n${db.company.name} (${db.company.phone})`;
    return `https://wa.me/?text=${encodeURIComponent(msg)}`;
  }, [lowStockRows, db.company.name, db.company.phone, today]);

  const handleCopyReorderList = async () => {
    if (lowStockRows.length === 0 || !navigator.clipboard) return;
    const text = lowStockRows
      .map(
        (r, i) =>
          `${i + 1}. ${r.item.name} (${r.item.packing}) | Stock: ${r.currentStock} | Threshold: ${r.threshold} | Suggested Order: ${r.suggestedReorder}`
      )
      .join('\n');
    try {
      await navigator.clipboard.writeText(
        `${db.company.name} - Low Stock Reorder List (${formatDateDisplay(today)})\n${text}`
      );
      setCopiedOrder(true);
      window.setTimeout(() => setCopiedOrder(false), 2000);
    } catch {
      // Clipboard unavailable
    }
  };

  const quickActions: Array<{
    title: string;
    subtitle: string;
    shortcut: string;
    view: ViewId;
    icon: React.FC<{ className?: string }>;
  }> = [
    {
      title: 'New Sale Bill',
      subtitle: 'Create GST / Retail bill with batch & free qty',
      shortcut: 'Alt+N',
      view: 'billing',
      icon: FilePlus2,
    },
    {
      title: 'Purchase Entry',
      subtitle: 'Record supplier bill & add stock batches',
      shortcut: 'Alt+P',
      view: 'purchase',
      icon: ShoppingCart,
    },
    {
      title: 'Stock & Batches',
      subtitle: 'Inspect MRP, PTR, rack & expiry dates',
      shortcut: 'Alt+I',
      view: 'inventory',
      icon: Package,
    },
    {
      title: 'Expiry / Damaged Goods',
      subtitle: 'Write off expired/damaged stock, batches & PDF log',
      shortcut: 'Alt+E',
      view: 'expiry-damaged',
      icon: PackageX,
    },
    {
      title: 'Stock & Sales History',
      subtitle: 'Custom date stocks, billed+free sales & closing PDF',
      shortcut: 'Alt+H',
      view: 'stock-statement',
      icon: ClipboardList,
    },
    {
      title: 'Parties & Ledger',
      subtitle: 'Manage customers, doctors, suppliers & ledgers',
      shortcut: 'Alt+L',
      view: 'parties',
      icon: Users,
    },
    {
      title: 'Payables & Receivables',
      subtitle: 'Track dues & record bill-linked payments/receipts',
      shortcut: 'Alt+R',
      view: 'payables-receivables',
      icon: Wallet,
    },
    {
      title: 'GSTR-1 & Reports',
      subtitle: 'Export GST summary & stock valuation CSV',
      shortcut: 'Alt+G',
      view: 'reports',
      icon: BarChart3,
    },
    {
      title: 'Drive Sync & .HTML',
      subtitle: 'Sync Windows + Android Tab & export .html',
      shortcut: 'Alt+S',
      view: 'sync',
      icon: CloudCog,
    },
  ];

  return (
    <div className="space-y-6">
      {/* Command Center Appearance Switcher (Light Mode / Dark Mode) */}
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#0B2A63]/10 text-[#0B2A63] dark:bg-blue-500/15 dark:text-blue-300">
            {theme === 'dark' ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
          </div>
          <div>
            <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
              Command Center Display Mode
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              Switch between Light Mode and Dark Mode anytime (A4 invoices always print in crisp white).
            </div>
          </div>
        </div>
        <div
          className="inline-flex rounded-lg border border-slate-300 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-slate-800"
          role="group"
          aria-label="Theme mode"
        >
          <button
            type="button"
            onClick={() => onSetTheme('light')}
            className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              theme === 'light'
                ? 'bg-white text-[#0B2A63] shadow-sm'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
            }`}
          >
            <Sun className="h-3.5 w-3.5 text-amber-500" />
            <span>Light Mode</span>
          </button>
          <button
            type="button"
            onClick={() => onSetTheme('dark')}
            className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              theme === 'dark'
                ? 'bg-[#0B2A63] text-white shadow-sm'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
            }`}
          >
            <Moon className="h-3.5 w-3.5" />
            <span>Dark Mode</span>
          </button>
        </div>
      </section>

      {/* KPI Row */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="text-xs font-medium text-slate-500">
            Today&apos;s Sales · {formatDateDisplay(today)}
          </div>
          <div className="mt-2 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {formatINR(todaysSales)}
          </div>
          <div className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
            Total Billed: {formatINR(totalSalesAll)}
          </div>
        </div>

        <button
          type="button"
          onClick={() => onNavigate('payables-receivables')}
          className="rounded-xl border border-slate-200 bg-white p-5 text-left transition-colors hover:border-[#179642]/50"
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Total Receivables (Debtors)</span>
            <ArrowRight className="h-3.5 w-3.5 text-slate-400" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold text-[#179642] tabular-nums">
            {formatINR(totalReceivables)}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {pendingSaleBillCount} pending bill{pendingSaleBillCount === 1 ? '' : 's'} ·{' '}
            {db.parties.filter((p) => p.type === 'customer').length} customers &amp; doctors
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('payables-receivables')}
          className="rounded-xl border border-slate-200 bg-white p-5 text-left transition-colors hover:border-[#0B2A63]/50"
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Total Payables (Creditors)</span>
            <ArrowRight className="h-3.5 w-3.5 text-slate-400" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold text-[#0B2A63] tabular-nums">
            {formatINR(totalPayables)}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {pendingPurchaseBillCount} pending bill{pendingPurchaseBillCount === 1 ? '' : 's'} ·{' '}
            {db.parties.filter((p) => p.type === 'supplier').length} pharma stockists
          </div>
        </button>

        <div
          className={`rounded-xl border p-5 ${
            lowStockRows.length > 0
              ? 'border-amber-300 bg-amber-50/40'
              : 'border-slate-200 bg-white'
          }`}
        >
          <div className="text-xs font-medium text-slate-500">Inventory Valuation (PTR)</div>
          <div className="mt-2 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {formatINR(stockPtrValue)}
          </div>
          <div className="mt-1 text-xs text-slate-600">
            {db.items.length} products ·{' '}
            <span className={lowStockRows.length > 0 ? 'font-bold text-amber-800' : ''}>
              {lowStockRows.length} low stock
            </span>{' '}
            · {expiryAlerts.length} expiry alerts
          </div>
        </div>
      </section>

      {/* MARG Quick Launch Grid */}
      <section>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-slate-900">Quick Operations</h2>
            <p className="text-xs text-slate-500">
              Keyboard shortcuts for Windows · Touch-ready for Android Tab
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={downloadingHtml}
              onClick={async () => {
                setDownloadingHtml(true);
                try {
                  await downloadPortableHtmlErp(db);
                } finally {
                  setDownloadingHtml(false);
                }
              }}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#179642] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#137c36] disabled:opacity-60 whitespace-nowrap"
            >
              <FileCode2 className="h-4 w-4" />
              <span>{downloadingHtml ? 'Preparing .HTML...' : 'Download Offline .HTML'}</span>
            </button>
            <button
              type="button"
              onClick={() => exportFullBackupPdf(db)}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              <FileText className="h-4 w-4 text-[#0B2A63]" />
              <span>Backup PDF</span>
            </button>
            <button
              type="button"
              onClick={() => exportFullCsvBundle(db)}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              <Download className="h-4 w-4 text-[#179642]" />
              <span>Backup CSV</span>
            </button>
            <button
              type="button"
              onClick={() => downloadSoftwareGuidebookPdf(db.company)}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#0B2A63]/30 bg-white px-3 py-2 text-xs font-semibold text-[#0B2A63] hover:bg-slate-50 whitespace-nowrap"
            >
              <BookOpen className="h-4 w-4 text-[#179642]" />
              <span>PDF Guidebook</span>
            </button>
          </div>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {quickActions.map((act) => {
            const Icon = act.icon;
            return (
              <button
                key={act.view}
                type="button"
                onClick={() => onNavigate(act.view)}
                className="group flex min-h-[76px] items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 text-left transition-colors hover:border-[#0B2A63]/40 hover:bg-slate-50"
              >
                <div className="flex items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#0B2A63]/10 text-[#0B2A63]">
                    <Icon className="h-5 w-5" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-slate-900">{act.title}</span>
                      <span className="font-mono text-[11px] text-slate-400">{act.shortcut}</span>
                    </div>
                    <div className="mt-0.5 text-xs text-slate-500">{act.subtitle}</div>
                  </div>
                </div>
                <ArrowRight className="h-4 w-4 shrink-0 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:text-[#0B2A63]" />
              </button>
            );
          })}
        </div>
      </section>

      {/* Dedicated Low Stock Alert & Reorder Prompt Section */}
      <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="flex flex-col gap-4 border-b border-slate-200 bg-slate-50/70 px-5 py-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-3">
            <div
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${
                lowStockRows.length > 0
                  ? 'bg-amber-100 text-amber-800'
                  : 'bg-emerald-100 text-emerald-700'
              }`}
            >
              {lowStockRows.length > 0 ? (
                <AlertTriangle className="h-5 w-5" />
              ) : (
                <CheckCircle2 className="h-5 w-5" />
              )}
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-bold text-slate-900">Low Stock Alert</h2>
                <span
                  className={`rounded-md px-2 py-0.5 font-mono text-xs font-bold tabular-nums ${
                    lowStockRows.length > 0
                      ? 'bg-amber-100 text-amber-900'
                      : 'bg-emerald-100 text-emerald-800'
                  }`}
                >
                  {lowStockRows.length > 0
                    ? `${lowStockRows.length} ${lowStockRows.length === 1 ? 'item' : 'items'} need reorder`
                    : 'All items healthy'}
                </span>
              </div>
              <p className="mt-0.5 text-xs text-slate-500">
                Highlights medicines strictly below your threshold so you can reorder stock in time.
              </p>
            </div>
          </div>

          {/* User-Defined Threshold Controls */}
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600">
              <SlidersHorizontal className="h-3.5 w-3.5 text-[#0B2A63]" />
              <span>Threshold:</span>
            </div>
            <div className="inline-flex rounded-lg border border-slate-300 bg-white p-0.5">
              <button
                type="button"
                onClick={() => setThresholdMode('item-min')}
                className={`min-h-[34px] rounded-md px-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  lowStockConfig.mode === 'item-min'
                    ? 'bg-[#0B2A63] text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Per-Item Min Stock
              </button>
              <button
                type="button"
                onClick={() => setThresholdMode('custom')}
                className={`min-h-[34px] rounded-md px-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  lowStockConfig.mode === 'custom'
                    ? 'bg-[#0B2A63] text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Custom Threshold
              </button>
            </div>

            {lowStockConfig.mode === 'custom' && (
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex items-center rounded-lg border border-slate-300 bg-white">
                  <button
                    type="button"
                    aria-label="Decrease threshold"
                    onClick={() => setCustomThreshold(lowStockConfig.customThreshold - 10)}
                    className="flex h-[36px] w-9 items-center justify-center border-r border-slate-200 text-slate-700 hover:bg-slate-100"
                  >
                    <Minus className="h-3.5 w-3.5" />
                  </button>
                  <input
                    type="number"
                    min={0}
                    aria-label="Custom low stock threshold"
                    value={lowStockConfig.customThreshold}
                    onChange={(e) => setCustomThreshold(Number(e.target.value))}
                    className="h-[36px] w-16 bg-transparent text-center font-mono text-xs font-bold text-slate-900 tabular-nums focus:outline-none"
                  />
                  <button
                    type="button"
                    aria-label="Increase threshold"
                    onClick={() => setCustomThreshold(lowStockConfig.customThreshold + 10)}
                    className="flex h-[36px] w-9 items-center justify-center border-l border-slate-200 text-slate-700 hover:bg-slate-100"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-1">
                  {THRESHOLD_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setCustomThreshold(preset)}
                      className={`min-h-[32px] rounded-md border px-2 font-mono text-[11px] font-semibold tabular-nums transition-colors ${
                        lowStockConfig.customThreshold === preset
                          ? 'border-[#0B2A63] bg-[#0B2A63] text-white'
                          : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Low Stock Table / Empty State */}
        {lowStockRows.length === 0 ? (
          <div className="flex flex-col items-center justify-between gap-3 px-5 py-6 text-center sm:flex-row sm:text-left">
            <div className="text-xs text-slate-600">
              No medicines are below{' '}
              <span className="font-mono font-semibold text-slate-900">
                {lowStockConfig.mode === 'custom'
                  ? `${lowStockConfig.customThreshold} units`
                  : 'their per-item minimum stock'}
              </span>
              . Increase the threshold above or adjust item minimums in{' '}
              <button
                type="button"
                onClick={() => onNavigate('inventory')}
                className="font-semibold text-[#0B2A63] hover:underline"
              >
                Stock &amp; Batches
              </button>
              .
            </div>
          </div>
        ) : (
          <>
            {/* Reorder Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-200/80 bg-amber-50/70 px-5 py-2.5">
              <div className="text-xs font-medium text-amber-950">
                Action required: <span className="font-bold">{lowStockRows.length}</span> product
                {lowStockRows.length === 1 ? '' : 's'} below{' '}
                {lowStockConfig.mode === 'custom'
                  ? `threshold (${lowStockConfig.customThreshold} units)`
                  : 'item minimum level'}
                .
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopyReorderList}
                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-3 py-1 text-xs font-semibold text-slate-800 hover:bg-amber-50"
                >
                  <Copy className="h-3.5 w-3.5 text-[#0B2A63]" />
                  <span>{copiedOrder ? 'Copied Reorder List!' : 'Copy Reorder List'}</span>
                </button>
                <a
                  href={whatsappReorderUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-[#179642] px-3 py-1 text-xs font-semibold text-white hover:bg-[#137c36]"
                >
                  <MessageCircle className="h-3.5 w-3.5" />
                  <span>WhatsApp Reorder List</span>
                </a>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <th className="px-4 py-2.5 font-semibold">Medicine / Packing</th>
                    <th className="px-4 py-2.5 font-semibold">Rack</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Current Stock</th>
                    <th className="px-4 py-2.5 text-center font-semibold">
                      {lowStockConfig.mode === 'item-min' ? 'Min Threshold (Editable)' : 'Threshold'}
                    </th>
                    <th className="px-4 py-2.5 text-right font-semibold">Shortage</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Reorder Prompt</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {lowStockRows.map(({ item, currentStock, threshold, deficit, suggestedReorder, ratio }) => {
                    const isOut = currentStock === 0;
                    const barPct = Math.max(4, Math.min(100, Math.round(ratio * 100)));
                    return (
                      <tr
                        key={item.id}
                        className={isOut ? 'bg-red-50/60 hover:bg-red-50' : 'bg-amber-50/35 hover:bg-amber-50/70'}
                      >
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2">
                            <span
                              className={`inline-block h-2.5 w-2.5 shrink-0 rounded-full ${
                                isOut ? 'bg-red-600' : 'bg-amber-500'
                              }`}
                            />
                            <div>
                              <div className="font-bold text-slate-900">{item.name}</div>
                              <div className="text-[11px] text-slate-500">
                                {item.packing} · {item.company}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3 font-mono text-slate-600">{item.rackLocation}</td>
                        <td className="px-4 py-3 text-right">
                          <div
                            className={`font-mono text-sm font-bold tabular-nums ${
                              isOut ? 'text-red-700' : 'text-amber-800'
                            }`}
                          >
                            {currentStock}
                          </div>
                          <div className="ml-auto mt-1 h-1.5 w-20 overflow-hidden rounded-full bg-slate-200">
                            <div
                              className={`h-full rounded-full ${
                                isOut ? 'bg-red-600' : 'bg-amber-500'
                              }`}
                              style={{ width: `${isOut ? 0 : barPct}%` }}
                            />
                          </div>
                        </td>
                        <td className="px-4 py-3 text-center">
                          {lowStockConfig.mode === 'item-min' ? (
                            <div className="inline-flex items-center rounded-md border border-slate-300 bg-white">
                              <button
                                type="button"
                                aria-label={`Decrease min stock for ${item.name}`}
                                onClick={() => onUpdateItemMinStock(item.id, item.minStock - 10)}
                                className="flex h-7 w-7 items-center justify-center border-r border-slate-200 text-slate-600 hover:bg-slate-100"
                              >
                                <Minus className="h-3 w-3" />
                              </button>
                              <input
                                type="number"
                                min={0}
                                aria-label={`Min stock for ${item.name}`}
                                value={item.minStock}
                                onChange={(e) =>
                                  onUpdateItemMinStock(item.id, Number(e.target.value) || 0)
                                }
                                className="h-7 w-12 bg-transparent text-center font-mono text-xs font-semibold text-slate-900 tabular-nums focus:outline-none"
                              />
                              <button
                                type="button"
                                aria-label={`Increase min stock for ${item.name}`}
                                onClick={() => onUpdateItemMinStock(item.id, item.minStock + 10)}
                                className="flex h-7 w-7 items-center justify-center border-l border-slate-200 text-slate-600 hover:bg-slate-100"
                              >
                                <Plus className="h-3 w-3" />
                              </button>
                            </div>
                          ) : (
                            <span className="font-mono font-semibold text-slate-700 tabular-nums">
                              {threshold}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <span
                            className={`inline-block rounded px-2 py-0.5 font-mono text-[11px] font-bold tabular-nums ${
                              isOut
                                ? 'bg-red-100 text-red-700'
                                : 'bg-amber-100 text-amber-900'
                            }`}
                          >
                            {isOut ? `OUT · Need +${suggestedReorder}` : `-${deficit} below`}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => onReorderItem(item.id, suggestedReorder)}
                            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#0B2A63] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#08204c] whitespace-nowrap"
                          >
                            <ShoppingBag className="h-3.5 w-3.5" />
                            <span>Reorder +{suggestedReorder}</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      {/* Split Panel: Recent Invoices + Expiry Watchlist */}
      <section className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Recent Sales */}
        <div className="rounded-xl border border-slate-200 bg-white xl:col-span-7">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
            <h2 className="text-sm font-bold text-slate-900">Recent Sale Invoices</h2>
            <button
              type="button"
              onClick={() => onNavigate('billing')}
              className="text-xs font-semibold text-[#0B2A63] hover:underline whitespace-nowrap"
            >
              Open Billing Register
            </button>
          </div>
          {db.sales.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              No sales recorded yet. Click <strong>New Sale Bill</strong> to generate your first GST invoice.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <th className="px-4 py-2.5 font-semibold">Invoice No</th>
                    <th className="px-4 py-2.5 font-semibold">Date</th>
                    <th className="px-4 py-2.5 font-semibold">Customer</th>
                    <th className="px-4 py-2.5 font-semibold">Status</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Amount</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Print</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {db.sales.slice(0, 6).map((inv) => {
                    const paySum = getSaleBillPaymentSummary(inv, db.vouchers);
                    return (
                      <tr key={inv.id} className="hover:bg-slate-50">
                        <td className="px-4 py-2.5 font-mono font-semibold text-[#0B2A63] tabular-nums">
                          {inv.invoiceNo}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-slate-600 tabular-nums">
                          {formatDateDisplay(inv.date)}
                        </td>
                        <td className="px-4 py-2.5 font-medium text-slate-800">{inv.partyName}</td>
                        <td className="px-4 py-2.5">
                          <span
                            className={`inline-block rounded px-2 py-0.5 text-[10px] font-bold ${
                              inv.billType === 'credit-note'
                                ? 'bg-slate-100 text-slate-700'
                                : paySum.status === 'paid'
                                ? 'bg-emerald-100 text-emerald-800'
                                : paySum.status === 'partial'
                                ? 'bg-amber-100 text-amber-900'
                                : 'bg-red-100 text-red-700'
                            }`}
                          >
                            {inv.billType === 'credit-note'
                              ? 'Credit Note'
                              : paySum.status === 'paid'
                              ? 'Paid'
                              : paySum.status === 'partial'
                              ? `Partial · Due ${formatINR(paySum.dueAmount)}`
                              : 'Credit Due'}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono font-semibold text-slate-900 tabular-nums">
                          {formatINR(inv.grandTotal)}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => onPrintInvoice(inv)}
                            className="inline-flex min-h-[32px] items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                          >
                            <Printer className="h-3.5 w-3.5" />
                            <span>Print</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Expiry Watchlist */}
        <div className="rounded-xl border border-slate-200 bg-white xl:col-span-5">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
            <h2 className="text-sm font-bold text-slate-900">Expiry Watchlist (≤ 90 Days)</h2>
            <button
              type="button"
              onClick={() => onNavigate('expiry-damaged')}
              className="text-xs font-semibold text-[#0B2A63] hover:underline whitespace-nowrap"
            >
              Write Off Stock
            </button>
          </div>
          <div className="divide-y divide-slate-100">
            {expiryAlerts.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                All active medicine batches are well within safe shelf life.
              </div>
            ) : (
              expiryAlerts.slice(0, 6).map((al, i) => (
                <div
                  key={`${al.batchNo}_${i}`}
                  className="flex items-center justify-between gap-3 px-5 py-3 text-xs"
                >
                  <div className="flex items-start gap-2.5">
                    <AlertCircle
                      className={`mt-0.5 h-4 w-4 shrink-0 ${
                        al.status === 'expired' ? 'text-red-600' : 'text-amber-600'
                      }`}
                    />
                    <div>
                      <div className="font-semibold text-slate-900">{al.itemName}</div>
                      <div className="text-slate-500">
                        Batch <span className="font-mono">{al.batchNo}</span> · Qty:{' '}
                        <span className="font-mono">{al.qty}</span>
                      </div>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div
                      className={`font-semibold ${
                        al.status === 'expired' ? 'text-red-600' : 'text-amber-700'
                      }`}
                    >
                      {al.status === 'expired' ? 'Expired' : 'Near Expiry'}
                    </div>
                    <div className="font-mono text-slate-500">
                      Exp {formatExpiryDisplay(al.expiry)}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </section>
    </div>
  );
};
