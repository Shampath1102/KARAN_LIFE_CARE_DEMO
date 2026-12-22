import React, { useMemo, useState } from 'react';
import {
  Calendar,
  ChevronDown,
  ChevronRight,
  Download,
  FileSpreadsheet,
  FileText,
  Filter,
  Package,
  Search,
} from 'lucide-react';
import {
  buildStockSalesStatement,
  computeMonthRange,
} from '../services/stockStatement';
import {
  downloadDailyStockSalesPdf,
  downloadStockSalesStatementPdf,
} from '../services/stockStatementPdfExport';
import { ErpDatabase } from '../types/erp';
import {
  downloadCsvFile,
  formatDateDisplay,
  formatINR,
  getTodayIso,
} from '../utils/formatters';

interface StockSalesStatementViewProps {
  db: ErpDatabase;
}

type StatementTab = 'product-summary' | 'daily-history';

export const StockSalesStatementView: React.FC<StockSalesStatementViewProps> = ({ db }) => {
  const today = getTodayIso();
  const initialMonth = today.slice(0, 7);
  const initialRange = computeMonthRange(initialMonth);

  const [fromDate, setFromDate] = useState<string>(initialRange.fromDate);
  const [toDate, setToDate] = useState<string>(initialRange.toDate);
  const [activeTab, setActiveTab] = useState<StatementTab>('product-summary');
  const [search, setSearch] = useState('');
  const [selectedItemId, setSelectedItemId] = useState<string>('all');
  const [onlyMovedProducts, setOnlyMovedProducts] = useState(false);
  const [onlyActiveDays, setOnlyActiveDays] = useState(false);
  const [includeDailyInSummaryPdf, setIncludeDailyInSummaryPdf] = useState(true);
  const [includeProductsInDailyPdf, setIncludeProductsInDailyPdf] = useState(true);
  const [expandedDates, setExpandedDates] = useState<Record<string, boolean>>({});

  const availableMonths = useMemo(() => {
    const set = new Set<string>([today.slice(0, 7)]);
    for (const s of db.sales) {
      if (s.date && s.date.length >= 7) set.add(s.date.slice(0, 7));
    }
    for (const p of db.purchases) {
      if (p.date && p.date.length >= 7) set.add(p.date.slice(0, 7));
    }
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [db.sales, db.purchases, today]);

  const sortedItems = useMemo(
    () => [...db.items].sort((a, b) => a.name.localeCompare(b.name)),
    [db.items]
  );

  const report = useMemo(
    () =>
      buildStockSalesStatement(db, fromDate, toDate, {
        itemIdFilter: selectedItemId,
      }),
    [db, fromDate, toDate, selectedItemId]
  );

  const filteredProductRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return report.productRows.filter((row) => {
      if (onlyMovedProducts) {
        const moved =
          row.inwardTotalQty > 0 ||
          row.billedSaleQty > 0 ||
          row.freeSaleQty > 0 ||
          row.returnQty > 0 ||
          row.writeOffQty > 0 ||
          row.totalSalesAmount !== 0;
        if (!moved) return false;
      }
      if (!q) return true;
      return (
        row.itemName.toLowerCase().includes(q) ||
        row.company.toLowerCase().includes(q) ||
        row.packing.toLowerCase().includes(q) ||
        row.hsn.toLowerCase().includes(q)
      );
    });
  }, [report.productRows, search, onlyMovedProducts]);

  const visibleProductTotals = useMemo(() => {
    return filteredProductRows.reduce(
      (acc, r) => {
        acc.opening += r.openingStock;
        acc.inward += r.inwardTotalQty;
        acc.billed += r.billedSaleQty;
        acc.free += r.freeSaleQty;
        acc.ret += r.returnQty;
        acc.billedPlusFree += r.billedPlusFreeQty;
        acc.writeOff += r.writeOffQty || 0;
        acc.sales = +(acc.sales + r.totalSalesAmount).toFixed(2);
        acc.closing += r.closingStock;
        acc.closingVal = +(acc.closingVal + r.closingPtrValue).toFixed(2);
        return acc;
      },
      {
        opening: 0,
        inward: 0,
        billed: 0,
        free: 0,
        ret: 0,
        billedPlusFree: 0,
        writeOff: 0,
        sales: 0,
        closing: 0,
        closingVal: 0,
      }
    );
  }, [filteredProductRows]);

  const filteredDailyRows = useMemo(() => {
    if (!onlyActiveDays) return report.dailyRows;
    return report.dailyRows.filter(
      (d) =>
        d.inwardTotalQty > 0 ||
        d.billedSaleQty > 0 ||
        d.freeSaleQty > 0 ||
        d.returnQty > 0 ||
        d.writeOffQty > 0 ||
        d.totalSalesAmount !== 0
    );
  }, [report.dailyRows, onlyActiveDays]);

  const selectedProductLabel = useMemo(() => {
    if (selectedItemId === 'all') return undefined;
    return sortedItems.find((i) => i.id === selectedItemId)?.name;
  }, [selectedItemId, sortedItems]);

  const applyPreset = (preset: 'today' | 'last7' | 'this-month' | 'last-month') => {
    if (preset === 'today') {
      setFromDate(today);
      setToDate(today);
      return;
    }
    if (preset === 'last7') {
      const end = new Date(`${today}T00:00:00`);
      const start = new Date(end.getTime());
      start.setDate(start.getDate() - 6);
      const y = start.getFullYear();
      const m = String(start.getMonth() + 1).padStart(2, '0');
      const d = String(start.getDate()).padStart(2, '0');
      setFromDate(`${y}-${m}-${d}`);
      setToDate(today);
      return;
    }
    if (preset === 'this-month') {
      const range = computeMonthRange(today.slice(0, 7));
      setFromDate(range.fromDate);
      setToDate(range.toDate);
      return;
    }
    const now = new Date(`${today}T00:00:00`);
    const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const prevYm = `${prev.getFullYear()}-${String(prev.getMonth() + 1).padStart(2, '0')}`;
    const range = computeMonthRange(prevYm);
    setFromDate(range.fromDate);
    setToDate(range.toDate);
  };

  const handleJumpMonth = (yyyyMm: string) => {
    if (!yyyyMm) return;
    const range = computeMonthRange(yyyyMm);
    setFromDate(range.fromDate);
    setToDate(range.toDate);
  };

  const formatMonthLabel = (yyyyMm: string) => {
    const [y, m] = yyyyMm.split('-');
    const d = new Date(Number(y), Number(m) - 1, 1);
    if (Number.isNaN(d.getTime())) return yyyyMm;
    return d.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });
  };

  const handleExportProductCsv = () => {
    downloadCsvFile(
      `Karan_Stock_Sales_Closing_${report.fromDate}_to_${report.toDate}.csv`,
      [
        [
          'Product Name',
          'Packing',
          'Company',
          'HSN',
          'Opening Stock',
          'Inward (Pur+Free)',
          'Total Sales (INR)',
          'Billed Sale Qty',
          'Free Qty',
          'Returns Qty',
          'Billed Sale + Free (Net Qty)',
          'Write-Off (Exp/Dmg)',
          'Closing Stock',
          'Closing Value (PTR)',
        ],
        ...filteredProductRows.map((r) => [
          r.itemName,
          r.packing,
          r.company,
          r.hsn,
          r.openingStock,
          r.inwardTotalQty,
          r.totalSalesAmount,
          r.billedSaleQty,
          r.freeSaleQty,
          r.returnQty,
          r.billedPlusFreeQty,
          r.writeOffQty || 0,
          r.closingStock,
          r.closingPtrValue,
        ]),
      ]
    );
  };

  const handleExportDailyCsv = () => {
    downloadCsvFile(
      `Karan_Daily_Stock_Sales_${report.fromDate}_to_${report.toDate}.csv`,
      [
        [
          'Date',
          'Opening Stock',
          'Inward (Pur+Free)',
          'Total Sales (INR)',
          'Billed Sale Qty',
          'Free Qty',
          'Returns Qty',
          'Billed Sale + Free (Net Qty)',
          'Write-Off (Exp/Dmg)',
          'Closing Stock',
          'Sale Invoices',
          'Purchase Bills',
        ],
        ...filteredDailyRows.map((d) => [
          d.date,
          d.openingStock,
          d.inwardTotalQty,
          d.totalSalesAmount,
          d.billedSaleQty,
          d.freeSaleQty,
          d.returnQty,
          d.billedPlusFreeQty,
          d.writeOffQty || 0,
          d.closingStock,
          d.invoiceCount,
          d.purchaseCount,
        ]),
      ]
    );
  };

  const toggleDateExpand = (dateStr: string) => {
    setExpandedDates((prev) => ({ ...prev, [dateStr]: !prev[dateStr] }));
  };

  return (
    <div className="space-y-5">
      {/* Custom Date Range & Export Toolbar */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
          {/* Date Pickers + Quick Presets */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#0B2A63] dark:text-blue-300">
                <Calendar className="h-4 w-4" />
                Custom Date Statement Range
              </span>
              <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                {formatDateDisplay(report.fromDate)} → {formatDateDisplay(report.toDate)} ({report.dayCount}{' '}
                {report.dayCount === 1 ? 'day' : 'days'})
              </span>
            </div>

            <div className="flex flex-wrap items-end gap-2.5">
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  From Date
                </label>
                <input
                  type="date"
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value || today)}
                  className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 font-mono text-xs text-slate-900 focus:border-[#0B2A63] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  To Date
                </label>
                <input
                  type="date"
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value || today)}
                  className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 font-mono text-xs text-slate-900 focus:border-[#0B2A63] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  Full Month (1st–End)
                </label>
                <select
                  value=""
                  onChange={(e) => handleJumpMonth(e.target.value)}
                  className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-800 focus:border-[#0B2A63] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                >
                  <option value="">Select Month...</option>
                  {availableMonths.map((m) => (
                    <option key={m} value={m}>
                      {formatMonthLabel(m)} (1st – End)
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 pb-0.5">
                <button
                  type="button"
                  onClick={() => applyPreset('today')}
                  className="min-h-[34px] rounded-lg border border-slate-300 bg-slate-50 px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  Today
                </button>
                <button
                  type="button"
                  onClick={() => applyPreset('last7')}
                  className="min-h-[34px] rounded-lg border border-slate-300 bg-slate-50 px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  Last 7 Days
                </button>
                <button
                  type="button"
                  onClick={() => applyPreset('this-month')}
                  className="min-h-[34px] rounded-lg border border-slate-300 bg-slate-50 px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  This Month
                </button>
                <button
                  type="button"
                  onClick={() => applyPreset('last-month')}
                  className="min-h-[34px] rounded-lg border border-slate-300 bg-slate-50 px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  Last Month
                </button>
              </div>
            </div>
          </div>

          {/* Primary PDF / CSV Download Actions */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                downloadStockSalesStatementPdf(report, db.company, {
                  rows: filteredProductRows,
                  filterLabel: selectedProductLabel || (onlyMovedProducts ? 'Moved Items' : undefined),
                  includeDailySummary: includeDailyInSummaryPdf,
                })
              }
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#0B2A63] px-4 py-2 text-xs font-semibold text-white hover:bg-[#08204c] whitespace-nowrap"
            >
              <FileText className="h-4 w-4" />
              <span>Download Statement PDF</span>
            </button>

            <button
              type="button"
              onClick={() =>
                downloadDailyStockSalesPdf(report, db.company, {
                  dailyRows: filteredDailyRows,
                  productLabel: selectedProductLabel,
                  includeProductLines: includeProductsInDailyPdf,
                })
              }
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#179642] px-4 py-2 text-xs font-semibold text-white hover:bg-[#137c36] whitespace-nowrap"
            >
              <Download className="h-4 w-4" />
              <span>Download Daily PDF</span>
            </button>

            <button
              type="button"
              onClick={activeTab === 'daily-history' ? handleExportDailyCsv : handleExportProductCsv}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 whitespace-nowrap"
            >
              <FileSpreadsheet className="h-4 w-4 text-[#179642]" />
              <span>Export CSV</span>
            </button>
          </div>
        </div>

        {/* Product Filter & PDF Options Row */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search product, company, HSN..."
                className="min-h-[36px] w-full rounded-lg border border-slate-300 bg-white pl-8 pr-3 text-xs text-slate-900 focus:border-[#0B2A63] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
            </div>

            <div className="flex items-center gap-1.5">
              <Filter className="h-3.5 w-3.5 text-slate-400" />
              <select
                value={selectedItemId}
                onChange={(e) => setSelectedItemId(e.target.value)}
                className="min-h-[36px] max-w-[240px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-800 focus:border-[#0B2A63] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                <option value="all">All Products ({db.items.length})</option>
                {sortedItems.map((itm) => (
                  <option key={itm.id} value={itm.id}>
                    {itm.name} ({itm.packing})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600 dark:text-slate-300">
            {activeTab === 'product-summary' ? (
              <>
                <label className="inline-flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={onlyMovedProducts}
                    onChange={(e) => setOnlyMovedProducts(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-slate-300 accent-[#0B2A63]"
                  />
                  <span>Only Sold / Purchased Items</span>
                </label>
                <label className="inline-flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={includeDailyInSummaryPdf}
                    onChange={(e) => setIncludeDailyInSummaryPdf(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-slate-300 accent-[#0B2A63]"
                  />
                  <span>Include Daily Table in Statement PDF</span>
                </label>
              </>
            ) : (
              <>
                <label className="inline-flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={onlyActiveDays}
                    onChange={(e) => setOnlyActiveDays(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-slate-300 accent-[#0B2A63]"
                  />
                  <span>Only Days With Sales / Purchases</span>
                </label>
                <label className="inline-flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={includeProductsInDailyPdf}
                    onChange={(e) => setIncludeProductsInDailyPdf(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-slate-300 accent-[#0B2A63]"
                  />
                  <span>Include Product Lines in Daily PDF</span>
                </label>
              </>
            )}
          </div>
        </div>
      </section>

      {/* KPI Summary Cards */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Total Sales (Period)
          </div>
          <div className="mt-1.5 font-mono text-2xl font-bold text-[#0B2A63] tabular-nums dark:text-blue-300">
            {formatINR(visibleProductTotals.sales)}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {report.totals.invoiceCount} sale invoice(s) · {report.totals.purchaseCount} purchase(s)
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Billed Sale + Free (Units)
          </div>
          <div className="mt-1.5 font-mono text-2xl font-bold text-[#179642] tabular-nums dark:text-emerald-400">
            {visibleProductTotals.billedPlusFree}
          </div>
          <div className="mt-1 font-mono text-xs text-slate-500 tabular-nums dark:text-slate-400">
            {visibleProductTotals.billed} Billed + {visibleProductTotals.free} Free
            {visibleProductTotals.ret > 0 ? ` - ${visibleProductTotals.ret} Return` : ''}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Opening Stock &amp; Inward
          </div>
          <div className="mt-1.5 font-mono text-2xl font-bold text-slate-900 tabular-nums dark:text-slate-100">
            {visibleProductTotals.opening}{' '}
            <span className="text-base font-semibold text-emerald-600 dark:text-emerald-400">
              +{visibleProductTotals.inward}
            </span>
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Held on {formatDateDisplay(report.fromDate)} + Purchased in range
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Closing Stock (as of {formatDateDisplay(report.toDate)})
          </div>
          <div className="mt-1.5 font-mono text-2xl font-bold text-slate-900 tabular-nums dark:text-slate-100">
            {visibleProductTotals.closing} Units
          </div>
          <div className="mt-1 font-mono text-xs text-slate-500 tabular-nums dark:text-slate-400">
            PTR Value: {formatINR(visibleProductTotals.closingVal)}
          </div>
        </div>
      </section>

      {/* Sub-Menu Tabs: Product-wise vs Daily Stock, Sales & Closing */}
      <div className="inline-flex flex-wrap rounded-lg border border-slate-200 bg-slate-100 p-1 dark:border-slate-800 dark:bg-slate-900">
        <button
          type="button"
          onClick={() => setActiveTab('product-summary')}
          className={`min-h-[38px] rounded-md px-4 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
            activeTab === 'product-summary'
              ? 'bg-white text-[#0B2A63] shadow-sm dark:bg-slate-800 dark:text-blue-300'
              : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
          }`}
        >
          Product-wise Statement ({filteredProductRows.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('daily-history')}
          className={`min-h-[38px] rounded-md px-4 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
            activeTab === 'daily-history'
              ? 'bg-white text-[#0B2A63] shadow-sm dark:bg-slate-800 dark:text-blue-300'
              : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
          }`}
        >
          Daily Stock, Sales &amp; Closing ({filteredDailyRows.length} days)
        </button>
      </div>

      {/* View 1: Product-wise Statement */}
      {activeTab === 'product-summary' && (
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          {filteredProductRows.length === 0 ? (
            <div className="p-10 text-center">
              <Package className="mx-auto h-9 w-9 text-slate-300 dark:text-slate-600" />
              <div className="mt-2 text-sm font-semibold text-slate-800 dark:text-slate-200">
                No Product Statement Records Found
              </div>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Add products in Stock &amp; Batches or adjust your date range / search filter.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-800/70 dark:text-slate-300">
                    <th className="px-3 py-3 font-semibold">#</th>
                    <th className="px-3 py-3 font-semibold">Product Name</th>
                    <th className="px-3 py-3 text-right font-semibold">Opening Stock</th>
                    <th className="px-3 py-3 text-right font-semibold">Inward (+)</th>
                    <th className="px-3 py-3 text-right font-semibold text-[#0B2A63] dark:text-blue-300">
                      Total Sales (₹)
                    </th>
                    <th className="px-3 py-3 text-right font-semibold text-[#179642] dark:text-emerald-400">
                      Billed Sale + Free
                    </th>
                    <th className="px-3 py-3 text-right font-semibold text-red-600 dark:text-red-400">
                      Write-Off (-)
                    </th>
                    <th className="px-3 py-3 text-right font-semibold">Closing Stock</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredProductRows.map((row, idx) => (
                    <tr
                      key={row.itemId}
                      className="hover:bg-slate-50 dark:hover:bg-slate-800/50"
                    >
                      <td className="px-3 py-2.5 font-mono text-slate-400 tabular-nums">
                        {idx + 1}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="font-bold text-slate-900 dark:text-slate-100">
                          {row.itemName}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {row.packing}
                          {row.company ? ` · ${row.company}` : ''}
                          {row.hsn ? ` · HSN ${row.hsn}` : ''}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-slate-700 tabular-nums dark:text-slate-300">
                        {row.openingStock}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                        {row.inwardTotalQty > 0 ? (
                          <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                            +{row.inwardTotalQty}
                            {row.inwardFreeQty > 0 ? ` (${row.inwardBilledQty}+${row.inwardFreeQty}F)` : ''}
                          </span>
                        ) : (
                          <span className="text-slate-400">0</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono font-semibold text-[#0B2A63] tabular-nums dark:text-blue-300">
                        {formatINR(row.totalSalesAmount)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                        <span className="font-bold text-[#179642] dark:text-emerald-400">
                          {row.billedPlusFreeQty}
                        </span>{' '}
                        <span className="text-[11px] text-slate-500 dark:text-slate-400">
                          ({row.billedSaleQty} + {row.freeSaleQty}F
                          {row.returnQty > 0 ? ` - ${row.returnQty}R` : ''})
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                        {(row.writeOffQty || 0) > 0 ? (
                          <span className="font-semibold text-red-600 dark:text-red-400">
                            -{row.writeOffQty}
                          </span>
                        ) : (
                          <span className="text-slate-400">0</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <div className="font-mono text-sm font-bold text-slate-900 tabular-nums dark:text-slate-100">
                          {row.closingStock}
                        </div>
                        <div className="font-mono text-[10px] text-slate-400 tabular-nums">
                          {formatINR(row.closingPtrValue)}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-slate-300 bg-slate-100 font-bold text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100">
                    <td className="px-3 py-3" colSpan={2}>
                      GRAND TOTAL ({filteredProductRows.length} Products)
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums">
                      {visibleProductTotals.opening}
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums">
                      +{visibleProductTotals.inward}
                    </td>
                    <td className="px-3 py-3 text-right font-mono text-[#0B2A63] tabular-nums dark:text-blue-300">
                      {formatINR(visibleProductTotals.sales)}
                    </td>
                    <td className="px-3 py-3 text-right font-mono text-[#179642] tabular-nums dark:text-emerald-400">
                      {visibleProductTotals.billedPlusFree} ({visibleProductTotals.billed} +{' '}
                      {visibleProductTotals.free}F)
                    </td>
                    <td className="px-3 py-3 text-right font-mono text-red-600 tabular-nums dark:text-red-400">
                      {visibleProductTotals.writeOff > 0 ? `-${visibleProductTotals.writeOff}` : '0'}
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums">
                      {visibleProductTotals.closing}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </section>
      )}

      {/* View 2: Daily Stock, Sales & Closing */}
      {activeTab === 'daily-history' && (
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          {filteredDailyRows.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
              No daily records match the selected filter. Uncheck &ldquo;Only Days With Sales /
              Purchases&rdquo; to inspect all calendar dates in your range.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-800/70 dark:text-slate-300">
                    <th className="px-3 py-3 font-semibold">Date</th>
                    <th className="px-3 py-3 text-right font-semibold">Opening Stock</th>
                    <th className="px-3 py-3 text-right font-semibold">Inward (+)</th>
                    <th className="px-3 py-3 text-right font-semibold text-[#0B2A63] dark:text-blue-300">
                      Total Sales (₹)
                    </th>
                    <th className="px-3 py-3 text-right font-semibold text-[#179642] dark:text-emerald-400">
                      Billed Sale + Free
                    </th>
                    <th className="px-3 py-3 text-right font-semibold text-red-600 dark:text-red-400">
                      Write-Off (-)
                    </th>
                    <th className="px-3 py-3 text-right font-semibold">Closing Stock</th>
                    <th className="px-3 py-3 text-right font-semibold">Activity</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredDailyRows.map((day) => {
                    const hasProducts = day.products.length > 0;
                    const isExpanded = Boolean(expandedDates[day.date]);
                    return (
                      <React.Fragment key={day.date}>
                        <tr
                          onClick={() => hasProducts && toggleDateExpand(day.date)}
                          className={`${
                            hasProducts ? 'cursor-pointer' : ''
                          } hover:bg-slate-50 dark:hover:bg-slate-800/50`}
                        >
                          <td className="px-3 py-2.5 font-mono font-semibold text-slate-900 tabular-nums dark:text-slate-100">
                            <div className="flex items-center gap-1.5">
                              {hasProducts ? (
                                isExpanded ? (
                                  <ChevronDown className="h-3.5 w-3.5 text-[#0B2A63] dark:text-blue-300" />
                                ) : (
                                  <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
                                )
                              ) : (
                                <span className="inline-block w-3.5" />
                              )}
                              <span>{formatDateDisplay(day.date)}</span>
                            </div>
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono text-slate-700 tabular-nums dark:text-slate-300">
                            {day.openingStock}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                            {day.inwardTotalQty > 0 ? (
                              <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                                +{day.inwardTotalQty}
                              </span>
                            ) : (
                              <span className="text-slate-400">0</span>
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono font-semibold text-[#0B2A63] tabular-nums dark:text-blue-300">
                            {formatINR(day.totalSalesAmount)}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                            {day.billedPlusFreeQty !== 0 ? (
                              <>
                                <span className="font-bold text-[#179642] dark:text-emerald-400">
                                  {day.billedPlusFreeQty}
                                </span>{' '}
                                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                                  ({day.billedSaleQty} + {day.freeSaleQty}F
                                  {day.returnQty > 0 ? ` - ${day.returnQty}R` : ''})
                                </span>
                              </>
                            ) : (
                              <span className="text-slate-400">0 (0 + 0F)</span>
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                            {(day.writeOffQty || 0) > 0 ? (
                              <span className="font-semibold text-red-600 dark:text-red-400">
                                -{day.writeOffQty}
                              </span>
                            ) : (
                              <span className="text-slate-400">0</span>
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono text-sm font-bold text-slate-900 tabular-nums dark:text-slate-100">
                            {day.closingStock}
                          </td>
                          <td className="px-3 py-2.5 text-right text-[11px] text-slate-500 dark:text-slate-400">
                            {hasProducts ? (
                              <span className="font-medium text-[#0B2A63] dark:text-blue-300">
                                {day.products.length} item(s) · {day.invoiceCount} bill(s)
                                {day.purchaseCount > 0 ? `, ${day.purchaseCount} pur` : ''}
                                {day.writeOffCount > 0 ? `, ${day.writeOffCount} w/o` : ''}
                              </span>
                            ) : (
                              <span>No movement</span>
                            )}
                          </td>
                        </tr>

                        {isExpanded && hasProducts && (
                          <tr className="bg-slate-50/80 dark:bg-slate-800/40">
                            <td colSpan={8} className="px-6 py-3">
                              <div className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                Product Breakdown on {formatDateDisplay(day.date)}
                              </div>
                              <table className="w-full text-left text-[11px]">
                                <thead>
                                  <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-700 dark:text-slate-400">
                                    <th className="py-1.5 pr-3 font-semibold">Product Name</th>
                                    <th className="py-1.5 px-2 text-right font-semibold">Opening</th>
                                    <th className="py-1.5 px-2 text-right font-semibold">Inward</th>
                                    <th className="py-1.5 px-2 text-right font-semibold">Total Sales</th>
                                    <th className="py-1.5 px-2 text-right font-semibold">
                                      Billed Sale + Free
                                    </th>
                                    <th className="py-1.5 px-2 text-right font-semibold text-red-600 dark:text-red-400">
                                      Write-Off
                                    </th>
                                    <th className="py-1.5 pl-2 text-right font-semibold">
                                      Closing Stock
                                    </th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-200/60 dark:divide-slate-700/60">
                                  {day.products.map((p) => (
                                    <tr key={p.itemId}>
                                      <td className="py-1.5 pr-3 font-semibold text-slate-800 dark:text-slate-200">
                                        {p.itemName}{' '}
                                        {p.packing ? (
                                          <span className="font-normal text-slate-500 dark:text-slate-400">
                                            ({p.packing})
                                          </span>
                                        ) : null}
                                      </td>
                                      <td className="py-1.5 px-2 text-right font-mono tabular-nums">
                                        {p.openingStock}
                                      </td>
                                      <td className="py-1.5 px-2 text-right font-mono tabular-nums">
                                        {p.inwardTotalQty > 0 ? `+${p.inwardTotalQty}` : '0'}
                                      </td>
                                      <td className="py-1.5 px-2 text-right font-mono font-semibold text-[#0B2A63] tabular-nums dark:text-blue-300">
                                        {formatINR(p.totalSalesAmount)}
                                      </td>
                                      <td className="py-1.5 px-2 text-right font-mono text-[#179642] tabular-nums dark:text-emerald-400">
                                        {p.billedPlusFreeQty} ({p.billedSaleQty} + {p.freeSaleQty}F)
                                      </td>
                                      <td className="py-1.5 px-2 text-right font-mono tabular-nums">
                                        {(p.writeOffQty || 0) > 0 ? (
                                          <span className="font-semibold text-red-600 dark:text-red-400">
                                            -{p.writeOffQty}
                                          </span>
                                        ) : (
                                          <span className="text-slate-400">0</span>
                                        )}
                                      </td>
                                      <td className="py-1.5 pl-2 text-right font-mono font-bold text-slate-900 tabular-nums dark:text-slate-100">
                                        {p.closingStock}
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
};
