import React, { useEffect, useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  MessageCircle,
  Plus,
  Printer,
  Search,
  ZoomIn,
} from 'lucide-react';
import { downloadSaleInvoicePdf } from '../services/invoicePdfExport';
import { ErpDatabase, SaleInvoice } from '../types/erp';
import {
  buildWhatsAppShareUrl,
  formatDateDisplay,
  formatINR,
} from '../utils/formatters';
import { A4InvoiceSheet } from './A4InvoiceSheet';

interface A4InvoiceGalleryViewProps {
  db: ErpDatabase;
  initialInvoiceId?: string | null;
  onNewSaleBill: () => void;
}

const ZOOM_OPTIONS: Array<{ label: string; value: number }> = [
  { label: '75%', value: 0.75 },
  { label: '85%', value: 0.85 },
  { label: '100%', value: 1 },
];

export const A4InvoiceGalleryView: React.FC<A4InvoiceGalleryViewProps> = ({
  db,
  initialInvoiceId,
  onNewSaleBill,
}) => {
  const [search, setSearch] = useState('');
  const [selectedCustomerId, setSelectedCustomerId] = useState('all');
  const [selectedMonth, setSelectedMonth] = useState('all');
  const [previewZoom, setPreviewZoom] = useState<number>(0.85);
  const [selectedId, setSelectedId] = useState<string>(
    initialInvoiceId || db.sales[0]?.id || ''
  );

  useEffect(() => {
    if (initialInvoiceId) {
      setSelectedId(initialInvoiceId);
    }
  }, [initialInvoiceId]);

  const customers = useMemo(
    () => db.parties.filter((p) => p.type === 'customer'),
    [db.parties]
  );

  const monthOptions = useMemo(() => {
    const months = new Set<string>();
    for (const s of db.sales) {
      if (s.date && s.date.length >= 7) {
        months.add(s.date.slice(0, 7));
      }
    }
    return Array.from(months).sort((a, b) => b.localeCompare(a));
  }, [db.sales]);

  const sortedFilteredSales = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...db.sales]
      .filter((s) => {
        if (selectedCustomerId !== 'all' && s.partyId !== selectedCustomerId) return false;
        if (selectedMonth !== 'all' && !s.date.startsWith(selectedMonth)) return false;
        if (q) {
          const hit =
            s.invoiceNo.toLowerCase().includes(q) ||
            s.partyName.toLowerCase().includes(q) ||
            (s.partyPhone || '').toLowerCase().includes(q) ||
            s.lines.some((l) => l.itemName.toLowerCase().includes(q));
          if (!hit) return false;
        }
        return true;
      })
      .sort(
        (a, b) =>
          b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)
      );
  }, [db.sales, selectedCustomerId, selectedMonth, search]);

  const activeInvoice: SaleInvoice | undefined = useMemo(() => {
    return (
      sortedFilteredSales.find((s) => s.id === selectedId) ||
      sortedFilteredSales[0] ||
      db.sales.find((s) => s.id === selectedId) ||
      db.sales[0]
    );
  }, [sortedFilteredSales, db.sales, selectedId]);

  const activeIndex = activeInvoice
    ? sortedFilteredSales.findIndex((s) => s.id === activeInvoice.id)
    : -1;

  const customer = activeInvoice
    ? customers.find((c) => c.id === activeInvoice.partyId)
    : undefined;

  const formatMonthLabel = (yyyyMm: string) => {
    const [y, m] = yyyyMm.split('-');
    const date = new Date(Number(y), Number(m) - 1, 1);
    return date.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });
  };

  if (db.sales.length === 0) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-12 text-center">
        <FileText className="mx-auto h-10 w-10 text-slate-300" />
        <h2 className="mt-3 text-base font-bold text-slate-900">
          No Sales Invoices Created Yet
        </h2>
        <p className="mx-auto mt-1 max-w-md text-xs text-slate-500">
          Create your first GST sale bill to preview its complete A4 Landscape printable sheet with company letterhead, tax breakup, UPI QR, and tearable acknowledgement slip.
        </p>
        <button
          type="button"
          onClick={onNewSaleBill}
          className="mt-4 inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-[#0B2A63] px-4 py-2 text-xs font-semibold text-white hover:bg-[#08204c]"
        >
          <Plus className="h-4 w-4" />
          <span>Create Sale Bill</span>
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5 xl:flex-row xl:items-start">
      {/* LEFT PANEL: INVOICE PICKER LIST (HIDDEN ON PRINT) */}
      <aside className="no-print w-full shrink-0 rounded-xl border border-slate-200 bg-white xl:w-[310px]">
        <div className="border-b border-slate-200 p-3.5 space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">Select Bill to View</h2>
            <span className="font-mono text-xs font-semibold text-slate-500 tabular-nums">
              {sortedFilteredSales.length} of {db.sales.length}
            </span>
          </div>

          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search invoice no, customer..."
              className="min-h-[40px] w-full rounded-lg border border-slate-300 pl-9 pr-3 text-xs text-slate-900 focus:border-[#0B2A63] focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <select
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              aria-label="Filter invoices by month"
              className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-2 text-xs font-medium text-slate-800 focus:border-[#0B2A63] focus:outline-none"
            >
              <option value="all">All Months</option>
              {monthOptions.map((m) => (
                <option key={m} value={m}>
                  {formatMonthLabel(m)}
                </option>
              ))}
            </select>

            <select
              value={selectedCustomerId}
              onChange={(e) => setSelectedCustomerId(e.target.value)}
              aria-label="Filter invoices by customer"
              className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-2 text-xs font-medium text-slate-800 focus:border-[#0B2A63] focus:outline-none"
            >
              <option value="all">All Parties</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="max-h-[340px] divide-y divide-slate-100 overflow-y-auto xl:max-h-[calc(100vh-250px)]">
          {sortedFilteredSales.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">
              No invoices match your search or filter.
            </div>
          ) : (
            sortedFilteredSales.map((inv) => {
              const isSelected = activeInvoice?.id === inv.id;
              return (
                <button
                  key={inv.id}
                  type="button"
                  onClick={() => setSelectedId(inv.id)}
                  className={`w-full px-3.5 py-3 text-left transition-colors ${
                    isSelected
                      ? 'bg-[#0B2A63]/5 ring-1 ring-inset ring-[#0B2A63]/30'
                      : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`font-mono text-xs font-bold ${
                        isSelected ? 'text-[#0B2A63]' : 'text-slate-900'
                      }`}
                    >
                      {inv.invoiceNo}
                    </span>
                    <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                      {formatDateDisplay(inv.date)}
                    </span>
                  </div>
                  <div className="mt-1 truncate text-xs font-semibold text-slate-800">
                    {inv.partyName}
                  </div>
                  <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500">
                    <span>
                      {inv.billType === 'credit-note'
                        ? 'Credit Note'
                        : inv.billType === 'retail-bill'
                        ? 'Retail'
                        : 'GST Invoice'}{' '}
                      · {inv.paymentMode}
                    </span>
                    <span className="font-mono font-bold text-slate-900 tabular-nums">
                      {formatINR(inv.grandTotal)}
                    </span>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </aside>

      {/* RIGHT PANEL: EXACT A4 SHEET VISUAL PREVIEW & PRINT ACTIONS */}
      <div className="min-w-0 flex-1 space-y-3">
        {activeInvoice && (
          <>
            {/* Top Action Toolbar (Hidden on Print) */}
            <div className="no-print flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-xs text-slate-500">
                  <span className="font-mono font-bold text-[#0B2A63]">
                    {activeInvoice.invoiceNo}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono">{formatDateDisplay(activeInvoice.date)}</span>
                  <span aria-hidden="true">·</span>
                  <span>{activeInvoice.isInterState ? 'IGST' : 'CGST + SGST'}</span>
                </div>
                <div className="truncate text-sm font-bold text-slate-900">
                  {activeInvoice.partyName} —{' '}
                  <span className="font-mono text-[#0B2A63] tabular-nums">
                    {formatINR(activeInvoice.grandTotal)}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {/* Prev / Next Invoice Navigation */}
                <div className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5">
                  <button
                    type="button"
                    disabled={activeIndex <= 0}
                    onClick={() => {
                      if (activeIndex > 0) {
                        setSelectedId(sortedFilteredSales[activeIndex - 1].id);
                      }
                    }}
                    className="inline-flex min-h-[36px] items-center gap-1 rounded-md px-2.5 text-xs font-semibold text-slate-700 hover:bg-white disabled:cursor-not-allowed disabled:opacity-40"
                    title="Previous invoice"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                    <span>Prev</span>
                  </button>
                  <button
                    type="button"
                    disabled={activeIndex < 0 || activeIndex >= sortedFilteredSales.length - 1}
                    onClick={() => {
                      if (activeIndex >= 0 && activeIndex < sortedFilteredSales.length - 1) {
                        setSelectedId(sortedFilteredSales[activeIndex + 1].id);
                      }
                    }}
                    className="inline-flex min-h-[36px] items-center gap-1 rounded-md px-2.5 text-xs font-semibold text-slate-700 hover:bg-white disabled:cursor-not-allowed disabled:opacity-40"
                    title="Next invoice"
                  >
                    <span>Next</span>
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>

                {/* Screen Preview Zoom */}
                <div className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 p-0.5">
                  <span className="inline-flex items-center gap-1 pl-2 pr-1 text-[11px] font-medium text-slate-500">
                    <ZoomIn className="h-3.5 w-3.5" />
                  </span>
                  {ZOOM_OPTIONS.map((z) => (
                    <button
                      key={z.value}
                      type="button"
                      onClick={() => setPreviewZoom(z.value)}
                      className={`min-h-[34px] rounded-md px-2 py-1 font-mono text-[11px] font-semibold transition-colors ${
                        previewZoom === z.value
                          ? 'bg-white text-[#0B2A63] shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {z.label}
                    </button>
                  ))}
                </div>

                <a
                  href={buildWhatsAppShareUrl(
                    activeInvoice,
                    db.company,
                    customer?.phone || activeInvoice.partyPhone
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#179642] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#137c36] whitespace-nowrap"
                >
                  <MessageCircle className="h-4 w-4" />
                  <span>WhatsApp</span>
                </a>

                <button
                  type="button"
                  onClick={() =>
                    void downloadSaleInvoicePdf(activeInvoice, db.company, customer, db.items)
                  }
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#0B2A63] bg-white px-3.5 py-2 text-xs font-semibold text-[#0B2A63] hover:bg-slate-50 whitespace-nowrap"
                >
                  <Download className="h-4 w-4" />
                  <span>Download PDF</span>
                </button>

                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#0B2A63] px-4 py-2 text-xs font-semibold text-white hover:bg-[#08204c] whitespace-nowrap"
                >
                  <Printer className="h-4 w-4" />
                  <span>Print A4 Sheet</span>
                </button>
              </div>
            </div>

            {/* Exact Printable A4 Landscape Sheet Canvas */}
            <div className="print-only-sheet rounded-xl border border-slate-300 bg-white p-3 shadow-sm sm:p-5">
              <div className="overflow-x-auto">
                <A4InvoiceSheet
                  invoice={activeInvoice}
                  company={db.company}
                  customer={customer}
                  items={db.items}
                  previewZoom={previewZoom}
                />
              </div>
            </div>

            <div className="no-print text-center text-[11px] text-slate-500">
              Exact A4 Landscape Print Sheet (297mm × 210mm) · Left: Main GST Tax Invoice · Right: Tearable Acknowledgement &amp; Payment Collection Slip
            </div>
          </>
        )}
      </div>
    </div>
  );
};
