import React, { useMemo, useState } from 'react';
import {
  Calendar,
  Download,
  FileText,
  Layers,
  List,
  MessageCircle,
  PackageX,
  Pencil,
  Printer,
  Search,
  Users,
  X,
} from 'lucide-react';
import {
  downloadPurchaseBillPdf,
  downloadSaleInvoicePdf,
} from '../services/invoicePdfExport';
import { ErpDatabase, PurchaseBill, SaleInvoice } from '../types/erp';
import {
  buildWhatsAppShareUrl,
  formatDateDisplay,
  formatExpiryDisplay,
  formatINR,
  formatNumber,
  getPurchaseBillPaymentSummary,
  getSaleBillPaymentSummary,
} from '../utils/formatters';

interface InvoicesViewProps {
  db: ErpDatabase;
  initialTab?: 'customer' | 'supplier';
  onPrintInvoice: (invoice: SaleInvoice) => void;
  onEditSaleInvoice: (invoiceId: string) => void;
  onEditPurchaseBill: (purchaseId: string) => void;
  onMarkDamaged?: (target: { itemId: string; batchNo?: string }) => void;
}

type DetailModalState =
  | { kind: 'sale'; invoice: SaleInvoice }
  | { kind: 'purchase'; bill: PurchaseBill }
  | null;

export const InvoicesView: React.FC<InvoicesViewProps> = ({
  db,
  initialTab = 'customer',
  onPrintInvoice,
  onEditSaleInvoice,
  onEditPurchaseBill,
  onMarkDamaged,
}) => {
  const [ledgerTab, setLedgerTab] = useState<'customer' | 'supplier'>(initialTab);
  const [viewMode, setViewMode] = useState<'partywise' | 'datewise'>('partywise');
  const [selectedPartyId, setSelectedPartyId] = useState<string>('all');
  const [fromDate, setFromDate] = useState<string>('');
  const [toDate, setToDate] = useState<string>('');
  const [search, setSearch] = useState<string>('');
  const [detailModal, setDetailModal] = useState<DetailModalState>(null);

  const customers = useMemo(
    () => db.parties.filter((p) => p.type === 'customer'),
    [db.parties]
  );
  const suppliers = useMemo(
    () => db.parties.filter((p) => p.type === 'supplier'),
    [db.parties]
  );

  const activePartyList = ledgerTab === 'customer' ? customers : suppliers;

  const switchLedgerTab = (tab: 'customer' | 'supplier') => {
    setLedgerTab(tab);
    setSelectedPartyId('all');
  };

  // Filtered Customer Sale Invoices sorted date-wise (newest first)
  const filteredSales = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...db.sales]
      .filter((s) => {
        if (selectedPartyId !== 'all' && s.partyId !== selectedPartyId) return false;
        if (fromDate && s.date < fromDate) return false;
        if (toDate && s.date > toDate) return false;
        if (q) {
          const hit =
            s.invoiceNo.toLowerCase().includes(q) ||
            s.partyName.toLowerCase().includes(q) ||
            s.paymentMode.toLowerCase().includes(q) ||
            s.lines.some((l) => l.itemName.toLowerCase().includes(q));
          if (!hit) return false;
        }
        return true;
      })
      .sort(
        (a, b) =>
          b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)
      );
  }, [db.sales, selectedPartyId, fromDate, toDate, search]);

  // Filtered Supplier Purchase Invoices sorted date-wise (newest first)
  const filteredPurchases = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...db.purchases]
      .filter((p) => {
        if (selectedPartyId !== 'all' && p.partyId !== selectedPartyId) return false;
        if (fromDate && p.date < fromDate) return false;
        if (toDate && p.date > toDate) return false;
        if (q) {
          const hit =
            p.entryNo.toLowerCase().includes(q) ||
            p.supplierBillNo.toLowerCase().includes(q) ||
            p.partyName.toLowerCase().includes(q) ||
            p.lines.some((l) => l.itemName.toLowerCase().includes(q));
          if (!hit) return false;
        }
        return true;
      })
      .sort(
        (a, b) =>
          b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)
      );
  }, [db.purchases, selectedPartyId, fromDate, toDate, search]);

  // Partywise Grouping for Sales
  const salesByParty = useMemo(() => {
    const map = new Map<
      string,
      {
        partyId: string;
        partyName: string;
        gstin: string;
        totalAmount: number;
        totalPaid: number;
        totalProfit: number;
        invoices: SaleInvoice[];
      }
    >();
    for (const inv of filteredSales) {
      const existing = map.get(inv.partyId) ?? {
        partyId: inv.partyId,
        partyName: inv.partyName,
        gstin: inv.partyGstin,
        totalAmount: 0,
        totalPaid: 0,
        totalProfit: 0,
        invoices: [],
      };
      const sign = inv.billType === 'credit-note' ? -1 : 1;
      const paySum = getSaleBillPaymentSummary(inv, db.vouchers);
      existing.totalAmount += sign * inv.grandTotal;
      existing.totalPaid += sign * paySum.totalPaid;
      existing.totalProfit += sign * (inv.totalProfit ?? 0);
      existing.invoices.push(inv);
      map.set(inv.partyId, existing);
    }
    return Array.from(map.values()).sort((a, b) => b.totalAmount - a.totalAmount);
  }, [filteredSales, db.vouchers]);

  // Partywise Grouping for Supplier Purchases
  const purchasesByParty = useMemo(() => {
    const map = new Map<
      string,
      {
        partyId: string;
        partyName: string;
        gstin: string;
        totalAmount: number;
        totalPaid: number;
        bills: PurchaseBill[];
      }
    >();
    for (const bill of filteredPurchases) {
      const existing = map.get(bill.partyId) ?? {
        partyId: bill.partyId,
        partyName: bill.partyName,
        gstin: bill.partyGstin,
        totalAmount: 0,
        totalPaid: 0,
        bills: [],
      };
      const paySum = getPurchaseBillPaymentSummary(bill, db.vouchers);
      existing.totalAmount += bill.grandTotal;
      existing.totalPaid += paySum.totalPaid;
      existing.bills.push(bill);
      map.set(bill.partyId, existing);
    }
    return Array.from(map.values()).sort((a, b) => b.totalAmount - a.totalAmount);
  }, [filteredPurchases, db.vouchers]);

  const totalSalesAmount = filteredSales.reduce(
    (s, inv) => s + (inv.billType === 'credit-note' ? -inv.grandTotal : inv.grandTotal),
    0
  );
  const totalPurchaseAmount = filteredPurchases.reduce((s, b) => s + b.grandTotal, 0);

  return (
    <div className="space-y-5">
      {/* Top Switcher: Customer Sale Invoices vs Supplier Purchase Invoices */}
      <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-center">
        <div className="inline-flex flex-wrap rounded-lg border border-slate-200 bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => switchLedgerTab('customer')}
            className={`inline-flex min-h-[40px] items-center gap-2 rounded-md px-4 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              ledgerTab === 'customer'
                ? 'bg-white text-[#0B2A63] shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <FileText className="h-3.5 w-3.5" />
            <span>Customer Sale Invoices ({db.sales.length})</span>
          </button>
          <button
            type="button"
            onClick={() => switchLedgerTab('supplier')}
            className={`inline-flex min-h-[40px] items-center gap-2 rounded-md px-4 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              ledgerTab === 'supplier'
                ? 'bg-white text-[#0B2A63] shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Users className="h-3.5 w-3.5" />
            <span>Supplier Purchase Invoices ({db.purchases.length})</span>
          </button>
        </div>

        {/* Partywise vs Datewise Toggle */}
        <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-1 self-start">
          <button
            type="button"
            onClick={() => setViewMode('partywise')}
            className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-md px-3 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
              viewMode === 'partywise'
                ? 'bg-[#0B2A63] text-white'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Layers className="h-3.5 w-3.5" />
            <span>Partywise View</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('datewise')}
            className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-md px-3 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
              viewMode === 'datewise'
                ? 'bg-[#0B2A63] text-white'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <List className="h-3.5 w-3.5" />
            <span>Date-wise List</span>
          </button>
        </div>
      </div>

      {/* Filters Card (Party + Date Range + Search) */}
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-12 md:items-end">
          <div className="md:col-span-4">
            <label className="mb-1 block text-xs font-semibold text-slate-600">
              {ledgerTab === 'customer' ? 'Filter by Customer (Partywise)' : 'Filter by Supplier (Partywise)'}
            </label>
            <select
              value={selectedPartyId}
              onChange={(e) => setSelectedPartyId(e.target.value)}
              className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-900 focus:border-[#0B2A63] focus:outline-none"
            >
              <option value="all">
                All {ledgerTab === 'customer' ? 'Customers' : 'Suppliers'} ({activePartyList.length})
              </option>
              {activePartyList.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} {p.gstin ? `(${p.gstin})` : ''}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <label className="mb-1 flex items-center gap-1 text-xs font-semibold text-slate-600">
              <Calendar className="h-3.5 w-3.5" />
              <span>From Date</span>
            </label>
            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="min-h-[42px] w-full rounded-lg border border-slate-300 px-2.5 font-mono text-xs text-slate-900 focus:border-[#0B2A63] focus:outline-none"
            />
          </div>

          <div className="md:col-span-2">
            <label className="mb-1 flex items-center gap-1 text-xs font-semibold text-slate-600">
              <Calendar className="h-3.5 w-3.5" />
              <span>To Date</span>
            </label>
            <input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="min-h-[42px] w-full rounded-lg border border-slate-300 px-2.5 font-mono text-xs text-slate-900 focus:border-[#0B2A63] focus:outline-none"
            />
          </div>

          <div className="md:col-span-4 flex items-end gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search invoice no, party, medicine..."
                className="min-h-[42px] w-full rounded-lg border border-slate-300 pl-9 pr-3 text-xs text-slate-900 focus:border-[#0B2A63] focus:outline-none"
              />
            </div>
            {(selectedPartyId !== 'all' || fromDate || toDate || search) && (
              <button
                type="button"
                onClick={() => {
                  setSelectedPartyId('all');
                  setFromDate('');
                  setToDate('');
                  setSearch('');
                }}
                className="min-h-[42px] rounded-lg border border-slate-300 px-3 text-xs font-semibold text-slate-600 hover:bg-slate-50 whitespace-nowrap"
              >
                Reset
              </button>
            )}
          </div>
        </div>

        {/* Summary Ribbon */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs">
          <div className="text-slate-500">
            Click any <strong className="text-[#0B2A63]">Invoice Number</strong> below to inspect full line items, batch numbers, GST breakup, PDF, and WhatsApp sharing.
          </div>
          <div className="font-mono font-bold text-slate-900 tabular-nums">
            {ledgerTab === 'customer'
              ? `${filteredSales.length} Sale Invoice(s) · Total: ${formatINR(totalSalesAmount)}`
              : `${filteredPurchases.length} Supplier Bill(s) · Total: ${formatINR(totalPurchaseAmount)}`}
          </div>
        </div>
      </div>

      {/* CUSTOMER SALE INVOICES */}
      {ledgerTab === 'customer' && (
        <>
          {filteredSales.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
              No customer sale invoices match the selected party or date range.
            </div>
          ) : viewMode === 'partywise' ? (
            <div className="space-y-4">
              {salesByParty.map((grp) => (
                <div
                  key={grp.partyId}
                  className="overflow-hidden rounded-xl border border-slate-200 bg-white"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-5 py-3.5">
                    <div>
                      <div className="text-sm font-bold text-slate-900">{grp.partyName}</div>
                      <div className="mt-0.5 font-mono text-[11px] text-slate-500">
                        GSTIN: {grp.gstin || 'Unregistered'} · {grp.invoices.length} Invoice(s)
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-4 text-xs font-mono tabular-nums">
                      <div>
                        <span className="text-slate-500">Total Billed: </span>
                        <strong className="text-[#0B2A63]">{formatINR(grp.totalAmount)}</strong>
                      </div>
                      <div>
                        <span className="text-slate-500">Paid: </span>
                        <strong className="text-[#179642]">{formatINR(grp.totalPaid)}</strong>
                      </div>
                      <div>
                        <span className="text-slate-500">Balance: </span>
                        <strong className="text-amber-700">
                          {formatINR(Math.max(0, grp.totalAmount - grp.totalPaid))}
                        </strong>
                      </div>
                    </div>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500">
                          <th className="px-4 py-2 font-semibold">Invoice No (Click for Details)</th>
                          <th className="px-4 py-2 font-semibold">Date</th>
                          <th className="px-4 py-2 font-semibold">Type / Mode</th>
                          <th className="px-4 py-2 text-right font-semibold">Items</th>
                          <th className="px-4 py-2 text-right font-semibold">Taxable</th>
                          <th className="px-4 py-2 text-right font-semibold">GST</th>
                          <th className="px-4 py-2 text-right font-semibold">Grand Total</th>
                          <th className="px-4 py-2 text-right font-semibold">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {grp.invoices.map((inv) => {
                          const paySum = getSaleBillPaymentSummary(inv, db.vouchers);
                          return (
                            <tr key={inv.id} className="hover:bg-slate-50">
                              <td className="px-4 py-2.5">
                                <button
                                  type="button"
                                  onClick={() => setDetailModal({ kind: 'sale', invoice: inv })}
                                  className="font-mono font-bold text-[#0B2A63] underline decoration-[#0B2A63]/40 underline-offset-2 hover:text-[#179642]"
                                >
                                  {inv.invoiceNo}
                                </button>
                              </td>
                              <td className="px-4 py-2.5 font-mono text-slate-600 tabular-nums">
                                {formatDateDisplay(inv.date)}
                              </td>
                              <td className="px-4 py-2.5">
                                {inv.billType === 'credit-note' ? (
                                  <span className="inline-block rounded bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                                    Credit Note
                                  </span>
                                ) : (
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span
                                      className={`inline-block rounded px-2 py-0.5 text-[11px] font-bold ${
                                        paySum.status === 'paid'
                                          ? 'bg-emerald-100 text-emerald-800'
                                          : paySum.status === 'partial'
                                          ? 'bg-amber-100 text-amber-900'
                                          : 'bg-red-100 text-red-700'
                                      }`}
                                    >
                                      {paySum.status === 'paid'
                                        ? 'Paid'
                                        : paySum.status === 'partial'
                                        ? `Partial · Due ${formatINR(paySum.dueAmount)}`
                                        : 'Credit Due'}
                                    </span>
                                    <span className="text-[11px] text-slate-500">
                                      {inv.paymentMode}
                                    </span>
                                  </div>
                                )}
                              </td>
                              <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                                {inv.lines.length}
                              </td>
                              <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                                {formatNumber(inv.taxableTotal)}
                              </td>
                              <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                                {formatNumber(inv.cgstTotal + inv.sgstTotal + inv.igstTotal)}
                              </td>
                              <td className="px-4 py-2.5 text-right font-mono font-bold text-slate-900 tabular-nums">
                                {formatINR(inv.grandTotal)}
                              </td>
                            <td className="px-4 py-2.5 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setDetailModal({ kind: 'sale', invoice: inv })}
                                  className="min-h-[32px] rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                                >
                                  View Details
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onEditSaleInvoice(inv.id)}
                                  className="inline-flex min-h-[32px] items-center gap-1 rounded border border-amber-300 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-900 hover:bg-amber-100"
                                  title="Edit sale invoice"
                                >
                                  <Pencil className="h-3 w-3" />
                                  <span>Edit</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const cust = customers.find((c) => c.id === inv.partyId);
                                    void downloadSaleInvoicePdf(inv, db.company, cust, db.items);
                                  }}
                                  className="inline-flex min-h-[32px] items-center gap-1 rounded border border-[#0B2A63]/30 bg-[#0B2A63]/5 px-2.5 py-1 text-[11px] font-semibold text-[#0B2A63] hover:bg-[#0B2A63]/10"
                                  title="Download PDF copy"
                                >
                                  <Download className="h-3 w-3" />
                                  <span>PDF</span>
                                </button>
                              </div>
                            </td>
                          </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                      <th className="px-4 py-2.5 font-semibold">Invoice No</th>
                      <th className="px-4 py-2.5 font-semibold">Date</th>
                      <th className="px-4 py-2.5 font-semibold">Customer</th>
                      <th className="px-4 py-2.5 font-semibold">Mode</th>
                      <th className="px-4 py-2.5 text-right font-semibold">Items</th>
                      <th className="px-4 py-2.5 text-right font-semibold">Taxable</th>
                      <th className="px-4 py-2.5 text-right font-semibold">Grand Total</th>
                      <th className="px-4 py-2.5 text-right font-semibold">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredSales.map((inv) => {
                      const paySum = getSaleBillPaymentSummary(inv, db.vouchers);
                      return (
                        <tr key={inv.id} className="hover:bg-slate-50">
                          <td className="px-4 py-2.5">
                            <button
                              type="button"
                              onClick={() => setDetailModal({ kind: 'sale', invoice: inv })}
                              className="font-mono font-bold text-[#0B2A63] underline decoration-[#0B2A63]/40 underline-offset-2 hover:text-[#179642]"
                            >
                              {inv.invoiceNo}
                            </button>
                          </td>
                          <td className="px-4 py-2.5 font-mono text-slate-600 tabular-nums">
                            {formatDateDisplay(inv.date)}
                          </td>
                          <td className="px-4 py-2.5 font-medium text-slate-900">{inv.partyName}</td>
                          <td className="px-4 py-2.5">
                            {inv.billType === 'credit-note' ? (
                              <span className="inline-block rounded bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                                Credit Note
                              </span>
                            ) : (
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span
                                  className={`inline-block rounded px-2 py-0.5 text-[11px] font-bold ${
                                    paySum.status === 'paid'
                                      ? 'bg-emerald-100 text-emerald-800'
                                      : paySum.status === 'partial'
                                      ? 'bg-amber-100 text-amber-900'
                                      : 'bg-red-100 text-red-700'
                                  }`}
                                >
                                  {paySum.status === 'paid'
                                    ? 'Paid'
                                    : paySum.status === 'partial'
                                    ? `Partial · Due ${formatINR(paySum.dueAmount)}`
                                    : 'Credit Due'}
                                </span>
                                <span className="text-[11px] text-slate-500">{inv.paymentMode}</span>
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                            {inv.lines.length}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                            {formatNumber(inv.taxableTotal)}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono font-bold text-slate-900 tabular-nums">
                            {formatINR(inv.grandTotal)}
                          </td>
                        <td className="px-4 py-2.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setDetailModal({ kind: 'sale', invoice: inv })}
                              className="min-h-[32px] rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                            >
                              Details
                            </button>
                            <button
                              type="button"
                              onClick={() => onEditSaleInvoice(inv.id)}
                              className="inline-flex min-h-[32px] items-center gap-1 rounded border border-amber-300 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-900 hover:bg-amber-100"
                              title="Edit sale invoice"
                            >
                              <Pencil className="h-3 w-3" />
                              <span>Edit</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const cust = customers.find((c) => c.id === inv.partyId);
                                void downloadSaleInvoicePdf(inv, db.company, cust, db.items);
                              }}
                              className="inline-flex min-h-[32px] items-center gap-1 rounded border border-[#0B2A63]/30 bg-[#0B2A63]/5 px-2.5 py-1 text-[11px] font-semibold text-[#0B2A63] hover:bg-[#0B2A63]/10"
                            >
                              <Download className="h-3 w-3" />
                              <span>PDF</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => onPrintInvoice(inv)}
                              className="inline-flex min-h-[32px] items-center gap-1 rounded border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                            >
                              <Printer className="h-3 w-3" />
                              <span>Print</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}

      {/* SUPPLIER PURCHASE INVOICES */}
      {ledgerTab === 'supplier' && (
        <>
          {filteredPurchases.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
              No supplier purchase invoices match the selected supplier or date range.
            </div>
          ) : viewMode === 'partywise' ? (
            <div className="space-y-4">
              {purchasesByParty.map((grp) => (
                <div
                  key={grp.partyId}
                  className="overflow-hidden rounded-xl border border-slate-200 bg-white"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-5 py-3.5">
                    <div>
                      <div className="text-sm font-bold text-slate-900">{grp.partyName}</div>
                      <div className="mt-0.5 font-mono text-[11px] text-slate-500">
                        GSTIN: {grp.gstin || '-'} · {grp.bills.length} Purchase Bill(s)
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-4 text-xs font-mono tabular-nums">
                      <div>
                        <span className="text-slate-500">Total Purchased: </span>
                        <strong className="text-[#0B2A63]">{formatINR(grp.totalAmount)}</strong>
                      </div>
                      <div>
                        <span className="text-slate-500">Paid: </span>
                        <strong className="text-[#179642]">{formatINR(grp.totalPaid)}</strong>
                      </div>
                      <div>
                        <span className="text-slate-500">Payable: </span>
                        <strong className="text-amber-700">
                          {formatINR(Math.max(0, grp.totalAmount - grp.totalPaid))}
                        </strong>
                      </div>
                    </div>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500">
                          <th className="px-4 py-2 font-semibold">Entry No (Click for Details)</th>
                          <th className="px-4 py-2 font-semibold">Supplier Bill No</th>
                          <th className="px-4 py-2 font-semibold">Date</th>
                          <th className="px-4 py-2 font-semibold">Mode</th>
                          <th className="px-4 py-2 text-right font-semibold">Items</th>
                          <th className="px-4 py-2 text-right font-semibold">Taxable</th>
                          <th className="px-4 py-2 text-right font-semibold">Grand Total</th>
                          <th className="px-4 py-2 text-right font-semibold">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {grp.bills.map((bill) => {
                          const paySum = getPurchaseBillPaymentSummary(bill, db.vouchers);
                          return (
                            <tr key={bill.id} className="hover:bg-slate-50">
                              <td className="px-4 py-2.5">
                                <button
                                  type="button"
                                  onClick={() => setDetailModal({ kind: 'purchase', bill })}
                                  className="font-mono font-bold text-[#0B2A63] underline decoration-[#0B2A63]/40 underline-offset-2 hover:text-[#179642]"
                                >
                                  {bill.entryNo}
                                </button>
                              </td>
                              <td className="px-4 py-2.5">
                                <button
                                  type="button"
                                  onClick={() => setDetailModal({ kind: 'purchase', bill })}
                                  className="font-mono font-semibold text-slate-800 hover:text-[#0B2A63]"
                                >
                                  {bill.supplierBillNo}
                                </button>
                              </td>
                              <td className="px-4 py-2.5 font-mono text-slate-600 tabular-nums">
                                {formatDateDisplay(bill.date)}
                              </td>
                              <td className="px-4 py-2.5">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span
                                    className={`inline-block rounded px-2 py-0.5 text-[11px] font-bold ${
                                      paySum.status === 'paid'
                                        ? 'bg-emerald-100 text-emerald-800'
                                        : paySum.status === 'partial'
                                        ? 'bg-amber-100 text-amber-900'
                                        : 'bg-red-100 text-red-700'
                                    }`}
                                  >
                                    {paySum.status === 'paid'
                                      ? 'Paid'
                                      : paySum.status === 'partial'
                                      ? `Partial · Due ${formatINR(paySum.dueAmount)}`
                                      : 'Credit Due'}
                                  </span>
                                  <span className="text-[11px] text-slate-500">
                                    {bill.paymentMode}
                                  </span>
                                </div>
                              </td>
                              <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                                {bill.lines.length}
                              </td>
                              <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                                {formatNumber(bill.taxableTotal)}
                              </td>
                              <td className="px-4 py-2.5 text-right font-mono font-bold text-slate-900 tabular-nums">
                                {formatINR(bill.grandTotal)}
                              </td>
                            <td className="px-4 py-2.5 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setDetailModal({ kind: 'purchase', bill })}
                                  className="min-h-[32px] rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                                >
                                  View Details
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onEditPurchaseBill(bill.id)}
                                  className="inline-flex min-h-[32px] items-center gap-1 rounded border border-amber-300 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-900 hover:bg-amber-100"
                                  title="Edit purchase bill"
                                >
                                  <Pencil className="h-3 w-3" />
                                  <span>Edit</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => downloadPurchaseBillPdf(bill, db.company)}
                                  className="inline-flex min-h-[32px] items-center gap-1 rounded border border-[#0B2A63]/30 bg-[#0B2A63]/5 px-2.5 py-1 text-[11px] font-semibold text-[#0B2A63] hover:bg-[#0B2A63]/10"
                                >
                                  <Download className="h-3 w-3" />
                                  <span>PDF</span>
                                </button>
                              </div>
                            </td>
                          </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                      <th className="px-4 py-2.5 font-semibold">Entry No</th>
                      <th className="px-4 py-2.5 font-semibold">Supplier Bill No</th>
                      <th className="px-4 py-2.5 font-semibold">Date</th>
                      <th className="px-4 py-2.5 font-semibold">Supplier</th>
                      <th className="px-4 py-2.5 font-semibold">Mode</th>
                      <th className="px-4 py-2.5 text-right font-semibold">Taxable</th>
                      <th className="px-4 py-2.5 text-right font-semibold">Grand Total</th>
                      <th className="px-4 py-2.5 text-right font-semibold">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredPurchases.map((bill) => {
                      const paySum = getPurchaseBillPaymentSummary(bill, db.vouchers);
                      return (
                        <tr key={bill.id} className="hover:bg-slate-50">
                          <td className="px-4 py-2.5">
                            <button
                              type="button"
                              onClick={() => setDetailModal({ kind: 'purchase', bill })}
                              className="font-mono font-bold text-[#0B2A63] underline decoration-[#0B2A63]/40 underline-offset-2 hover:text-[#179642]"
                            >
                              {bill.entryNo}
                            </button>
                          </td>
                          <td className="px-4 py-2.5 font-mono font-semibold text-slate-800">
                            {bill.supplierBillNo}
                          </td>
                          <td className="px-4 py-2.5 font-mono text-slate-600 tabular-nums">
                            {formatDateDisplay(bill.date)}
                          </td>
                          <td className="px-4 py-2.5 font-medium text-slate-900">{bill.partyName}</td>
                          <td className="px-4 py-2.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className={`inline-block rounded px-2 py-0.5 text-[11px] font-bold ${
                                  paySum.status === 'paid'
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : paySum.status === 'partial'
                                    ? 'bg-amber-100 text-amber-900'
                                    : 'bg-red-100 text-red-700'
                                }`}
                              >
                                {paySum.status === 'paid'
                                  ? 'Paid'
                                  : paySum.status === 'partial'
                                  ? `Partial · Due ${formatINR(paySum.dueAmount)}`
                                  : 'Credit Due'}
                              </span>
                              <span className="text-[11px] text-slate-500">{bill.paymentMode}</span>
                            </div>
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                            {formatNumber(bill.taxableTotal)}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono font-bold text-slate-900 tabular-nums">
                            {formatINR(bill.grandTotal)}
                          </td>
                        <td className="px-4 py-2.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setDetailModal({ kind: 'purchase', bill })}
                              className="min-h-[32px] rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                            >
                              Details
                            </button>
                            <button
                              type="button"
                              onClick={() => onEditPurchaseBill(bill.id)}
                              className="inline-flex min-h-[32px] items-center gap-1 rounded border border-amber-300 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-900 hover:bg-amber-100"
                              title="Edit purchase bill"
                            >
                              <Pencil className="h-3 w-3" />
                              <span>Edit</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => downloadPurchaseBillPdf(bill, db.company)}
                              className="inline-flex min-h-[32px] items-center gap-1 rounded border border-[#0B2A63]/30 bg-[#0B2A63]/5 px-2.5 py-1 text-[11px] font-semibold text-[#0B2A63] hover:bg-[#0B2A63]/10"
                            >
                              <Download className="h-3 w-3" />
                              <span>PDF</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}

      {/* COMPLETE INVOICE DETAIL MODAL */}
      {detailModal && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/60 p-3 sm:p-6">
          <div className="w-full max-w-5xl rounded-xl border border-slate-200 bg-white p-5 shadow-2xl sm:p-6">
            {detailModal.kind === 'sale' ? (
              (() => {
                const inv = detailModal.invoice;
                const cust = customers.find((c) => c.id === inv.partyId);
                const waUrl = buildWhatsAppShareUrl(
                  inv,
                  db.company,
                  cust?.phone || inv.partyPhone
                );
                return (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-4">
                      <div>
                        <div className="text-xs font-bold uppercase tracking-wider text-[#179642]">
                          Customer Sale Invoice Details
                        </div>
                        <h3 className="mt-0.5 font-mono text-lg font-extrabold text-[#0B2A63]">
                          {inv.invoiceNo}
                        </h3>
                        <p className="text-xs text-slate-500">
                          Date: <strong className="font-mono">{formatDateDisplay(inv.date)}</strong> ·
                          Mode: <strong>{inv.paymentMode}</strong> · Tax:{' '}
                          <strong>{inv.isInterState ? 'IGST' : 'CGST + SGST'}</strong>
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setDetailModal(null);
                            onEditSaleInvoice(inv.id);
                          }}
                          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-amber-400 bg-amber-50 px-3.5 py-1.5 text-xs font-semibold text-amber-950 hover:bg-amber-100"
                        >
                          <Pencil className="h-4 w-4" />
                          <span>Edit Invoice</span>
                        </button>
                        <a
                          href={waUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#179642] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#137c36]"
                        >
                          <MessageCircle className="h-4 w-4" />
                          <span>WhatsApp</span>
                        </a>
                        <button
                          type="button"
                          onClick={() => void downloadSaleInvoicePdf(inv, db.company, cust, db.items)}
                          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#0B2A63] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#0B2A63] hover:bg-slate-50"
                        >
                          <Download className="h-4 w-4" />
                          <span>Download PDF</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setDetailModal(null);
                            onPrintInvoice(inv);
                          }}
                          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#0B2A63] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#08204c]"
                        >
                          <Printer className="h-4 w-4" />
                          <span>Print A4</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setDetailModal(null)}
                          className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          <X className="h-4 w-4" />
                          <span>Close</span>
                        </button>
                      </div>
                    </div>

                    {/* Customer & Dispatch Summary */}
                    <div className="grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs sm:grid-cols-2">
                      <div>
                        <div className="text-[11px] font-semibold uppercase text-slate-500">
                          Customer Party
                        </div>
                        <div className="mt-0.5 text-sm font-bold text-slate-900">
                          {inv.partyName}
                        </div>
                        <div className="text-slate-600">{inv.partyAddress || '-'}</div>
                      </div>
                      <div className="space-y-0.5 font-mono text-slate-700 sm:text-right">
                        <div>GSTIN: {inv.partyGstin || 'Unregistered'}</div>
                        <div>DL No.: {inv.partyDlNo || '-'}</div>
                        <div>State Code: {inv.partyStateCode}</div>
                        {(inv.lrNo || inv.transport || inv.cases) && (
                          <div>
                            L.R.: {inv.lrNo || '-'} · Cases: {inv.cases || '-'} · Transport: {inv.transport || '-'}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Line Items Table */}
                    <div className="overflow-x-auto rounded-lg border border-slate-200">
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr className="border-b border-slate-200 bg-slate-100 text-slate-700">
                            <th className="px-2.5 py-2 font-semibold">Sno</th>
                            <th className="px-2.5 py-2 font-semibold">HSN</th>
                            <th className="px-2.5 py-2 font-semibold">Product &amp; Pack</th>
                            <th className="px-2.5 py-2 font-semibold">MFG</th>
                            <th className="px-2.5 py-2 font-semibold">Batch / Exp</th>
                            <th className="px-2.5 py-2 text-right font-semibold">Qty+Free</th>
                            <th className="px-2.5 py-2 text-right font-semibold">M.R.P.</th>
                            <th className="px-2.5 py-2 text-right font-semibold">Rate</th>
                            <th className="px-2.5 py-2 text-right font-semibold">Dis%</th>
                            <th className="px-2.5 py-2 text-right font-semibold">Taxable</th>
                            <th className="px-2.5 py-2 text-right font-semibold">GST%</th>
                            <th className="px-2.5 py-2 text-right font-semibold">Tax Amt</th>
                            <th className="px-2.5 py-2 text-right font-semibold">Total</th>
                            <th className="px-2.5 py-2 text-right font-semibold">Profit</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {inv.lines.map((l, idx) => {
                            const matchedItem = db.items.find((i) => i.id === l.itemId);
                            const mfgLabel = l.mfg || matchedItem?.company || '-';
                            const lineTax = +(l.cgstAmount + l.sgstAmount + l.igstAmount).toFixed(2);
                            return (
                              <tr key={l.id}>
                                <td className="px-2.5 py-2 font-mono">{idx + 1}</td>
                                <td className="px-2.5 py-2 font-mono">{l.hsn}</td>
                                <td className="px-2.5 py-2">
                                  <div className="font-semibold text-slate-900">{l.itemName}</div>
                                  <div className="text-[11px] text-slate-500">{l.packing}</div>
                                </td>
                                <td className="px-2.5 py-2 text-[11px] text-slate-600">{mfgLabel}</td>
                                <td className="px-2.5 py-2 font-mono">
                                  {l.batchNo} · {formatExpiryDisplay(l.expiry)}
                                </td>
                                <td className="px-2.5 py-2 text-right font-mono font-semibold tabular-nums">
                                  {l.qty}
                                  {l.freeQty > 0 ? `+${l.freeQty}F` : ''}
                                </td>
                                <td className="px-2.5 py-2 text-right font-mono tabular-nums">
                                  {formatNumber(l.mrp)}
                                </td>
                                <td className="px-2.5 py-2 text-right font-mono tabular-nums">
                                  {formatNumber(l.rate)}
                                </td>
                                <td className="px-2.5 py-2 text-right font-mono tabular-nums">
                                  {l.discountPct}%
                                </td>
                                <td className="px-2.5 py-2 text-right font-mono tabular-nums">
                                  {formatNumber(l.taxableAmount)}
                                </td>
                                <td className="px-2.5 py-2 text-right font-mono tabular-nums">
                                  {l.gstRate}%
                                </td>
                                <td className="px-2.5 py-2 text-right font-mono tabular-nums">
                                  {formatNumber(lineTax)}
                                </td>
                                <td className="px-2.5 py-2 text-right font-mono font-bold tabular-nums">
                                  {formatNumber(l.totalAmount)}
                                </td>
                                <td className="px-2.5 py-2 text-right font-mono font-semibold text-[#179642] tabular-nums">
                                  {l.profitAmount !== undefined ? formatNumber(l.profitAmount) : '-'}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>

                    {/* Totals & Synced Payment Summary */}
                    {(() => {
                      const paySum = getSaleBillPaymentSummary(inv, db.vouchers);
                      return (
                        <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs">
                          <div className="flex flex-wrap items-center justify-between gap-4">
                            <div className="text-slate-600">
                              <div>
                                Notes: <strong>{inv.notes || 'None'}</strong>
                              </div>
                              {inv.totalProfit !== undefined && (
                                <div className="mt-1 font-mono font-semibold text-[#179642]">
                                  Invoice Net Profit: {formatINR(inv.totalProfit)}
                                </div>
                              )}
                            </div>
                            <div className="flex flex-wrap items-center gap-4 font-mono tabular-nums">
                              <span>SubTotal: {formatINR(inv.subTotal)}</span>
                              <span>Disc: {formatINR(inv.totalDiscount)}</span>
                              <span>Taxable: {formatINR(inv.taxableTotal)}</span>
                              <span>CGST: {formatINR(inv.cgstTotal)}</span>
                              <span>SGST: {formatINR(inv.sgstTotal)}</span>
                              <span>IGST: {formatINR(inv.igstTotal)}</span>
                              <span className="text-sm font-extrabold text-[#0B2A63]">
                                Grand Total: {formatINR(inv.grandTotal)}
                              </span>
                            </div>
                          </div>
                          {inv.billType !== 'credit-note' && (
                            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-2 font-mono tabular-nums">
                              <span
                                className={`rounded px-2 py-0.5 text-[11px] font-bold ${
                                  paySum.status === 'paid'
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : paySum.status === 'partial'
                                    ? 'bg-amber-100 text-amber-900'
                                    : 'bg-red-100 text-red-700'
                                }`}
                              >
                                Status:{' '}
                                {paySum.status === 'paid'
                                  ? 'Paid'
                                  : paySum.status === 'partial'
                                  ? 'Partial'
                                  : 'Credit Due'}
                              </span>
                              <div className="flex flex-wrap items-center gap-4">
                                <span>Paid on Bill: {formatINR(paySum.billPaid)}</span>
                                {paySum.voucherPaid > 0 && (
                                  <span className="text-[#0B2A63]">
                                    Linked Receipts ({paySum.linkedVouchers.length}):{' '}
                                    {formatINR(paySum.voucherPaid)}
                                  </span>
                                )}
                                <span className="font-bold text-[#179642]">
                                  Total Paid: {formatINR(paySum.totalPaid)}
                                </span>
                                <span
                                  className={`font-bold ${
                                    paySum.dueAmount > 0.01 ? 'text-red-700' : 'text-slate-600'
                                  }`}
                                >
                                  Balance Due: {formatINR(paySum.dueAmount)}
                                </span>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })()}
                  </div>
                );
              })()
            ) : (
              (() => {
                const bill = detailModal.bill;
                return (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-4">
                      <div>
                        <div className="text-xs font-bold uppercase tracking-wider text-[#0B2A63]">
                          Supplier Purchase Bill Details
                        </div>
                        <h3 className="mt-0.5 font-mono text-lg font-extrabold text-[#0B2A63]">
                          {bill.entryNo} · Supplier Bill: {bill.supplierBillNo}
                        </h3>
                        <p className="text-xs text-slate-500">
                          Date: <strong className="font-mono">{formatDateDisplay(bill.date)}</strong> ·
                          Mode: <strong>{bill.paymentMode}</strong> · Tax:{' '}
                          <strong>{bill.isInterState ? 'IGST' : 'CGST + SGST'}</strong>
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setDetailModal(null);
                            onEditPurchaseBill(bill.id);
                          }}
                          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-amber-400 bg-amber-50 px-3.5 py-1.5 text-xs font-semibold text-amber-950 hover:bg-amber-100"
                        >
                          <Pencil className="h-4 w-4" />
                          <span>Edit Bill</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => downloadPurchaseBillPdf(bill, db.company)}
                          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#0B2A63] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#08204c]"
                        >
                          <Download className="h-4 w-4" />
                          <span>Download PDF</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setDetailModal(null)}
                          className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          <X className="h-4 w-4" />
                          <span>Close</span>
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs sm:grid-cols-2">
                      <div>
                        <div className="text-[11px] font-semibold uppercase text-slate-500">
                          Supplier / Pharma Stockist
                        </div>
                        <div className="mt-0.5 text-sm font-bold text-slate-900">
                          {bill.partyName}
                        </div>
                      </div>
                      <div className="font-mono text-slate-700 sm:text-right">
                        <div>GSTIN: {bill.partyGstin || '-'}</div>
                        <div>Supplier Invoice: {bill.supplierBillNo}</div>
                      </div>
                    </div>

                    <div className="overflow-x-auto rounded-lg border border-slate-200">
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr className="border-b border-slate-200 bg-slate-100 text-slate-700">
                            <th className="px-3 py-2 font-semibold">#</th>
                            <th className="px-3 py-2 font-semibold">Product &amp; Pack</th>
                            <th className="px-3 py-2 font-semibold">HSN</th>
                            <th className="px-3 py-2 font-semibold">Batch / Exp</th>
                            <th className="px-3 py-2 text-right font-semibold">Pur + Free</th>
                            <th className="px-3 py-2 text-right font-semibold">Pur. Rate</th>
                            <th className="px-3 py-2 text-right font-semibold">PTR</th>
                            <th className="px-3 py-2 text-right font-semibold">MRP</th>
                            <th className="px-3 py-2 text-right font-semibold">GST%</th>
                            <th className="px-3 py-2 text-right font-semibold">Total</th>
                            {onMarkDamaged && (
                              <th className="px-3 py-2 text-right font-semibold">Damage</th>
                            )}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {bill.lines.map((l, idx) => {
                            const itemExists = db.items.some((i) => i.id === l.itemId);
                            return (
                              <tr key={l.id}>
                                <td className="px-3 py-2 font-mono">{idx + 1}</td>
                                <td className="px-3 py-2">
                                  <div className="font-semibold text-slate-900">{l.itemName}</div>
                                  <div className="text-[11px] text-slate-500">{l.packing}</div>
                                </td>
                                <td className="px-3 py-2 font-mono">{l.hsn}</td>
                                <td className="px-3 py-2 font-mono">
                                  {l.batchNo} · {formatExpiryDisplay(l.expiry)}
                                </td>
                                <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums">
                                  {l.qty} + {l.freeQty}F
                                </td>
                                <td className="px-3 py-2 text-right font-mono tabular-nums">
                                  {formatNumber(l.purchaseRate)}
                                </td>
                                <td className="px-3 py-2 text-right font-mono text-[#179642] tabular-nums">
                                  {formatNumber(l.ptr)}
                                </td>
                                <td className="px-3 py-2 text-right font-mono tabular-nums">
                                  {formatNumber(l.mrp)}
                                </td>
                                <td className="px-3 py-2 text-right font-mono tabular-nums">
                                  {l.gstRate}%
                                </td>
                                <td className="px-3 py-2 text-right font-mono font-bold tabular-nums">
                                  {formatNumber(l.totalAmount)}
                                </td>
                                {onMarkDamaged && (
                                  <td className="px-3 py-2 text-right whitespace-nowrap">
                                    <button
                                      type="button"
                                      disabled={!itemExists}
                                      onClick={() => {
                                        setDetailModal(null);
                                        onMarkDamaged({
                                          itemId: l.itemId,
                                          batchNo: l.batchNo,
                                        });
                                      }}
                                      className="inline-flex min-h-[28px] items-center gap-1 rounded border border-orange-300 bg-orange-50 px-2 py-1 text-[11px] font-semibold text-orange-800 hover:bg-orange-100 disabled:opacity-40"
                                      title={
                                        itemExists
                                          ? 'Mark this bought batch as damaged / expired'
                                          : 'Product no longer in inventory'
                                      }
                                    >
                                      <PackageX className="h-3 w-3" />
                                      <span>Damaged</span>
                                    </button>
                                  </td>
                                )}
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>

                    {(() => {
                      const paySum = getPurchaseBillPaymentSummary(bill, db.vouchers);
                      return (
                        <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs">
                          <div className="flex flex-wrap items-center justify-between gap-4">
                            <div className="text-slate-600">
                              Notes: <strong>{bill.notes || 'None'}</strong>
                            </div>
                            <div className="flex flex-wrap items-center gap-4 font-mono tabular-nums">
                              <span>Taxable: {formatINR(bill.taxableTotal)}</span>
                              <span>
                                GST: {formatINR(bill.cgstTotal + bill.sgstTotal + bill.igstTotal)}
                              </span>
                              <span className="text-sm font-extrabold text-[#0B2A63]">
                                Grand Total: {formatINR(bill.grandTotal)}
                              </span>
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-2 font-mono tabular-nums">
                            <span
                              className={`rounded px-2 py-0.5 text-[11px] font-bold ${
                                paySum.status === 'paid'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : paySum.status === 'partial'
                                  ? 'bg-amber-100 text-amber-900'
                                  : 'bg-red-100 text-red-700'
                              }`}
                            >
                              Status:{' '}
                              {paySum.status === 'paid'
                                ? 'Paid'
                                : paySum.status === 'partial'
                                ? 'Partial'
                                : 'Credit Due'}
                            </span>
                            <div className="flex flex-wrap items-center gap-4">
                              <span>Paid on Bill: {formatINR(paySum.billPaid)}</span>
                              {paySum.voucherPaid > 0 && (
                                <span className="text-[#0B2A63]">
                                  Linked Payments ({paySum.linkedVouchers.length}):{' '}
                                  {formatINR(paySum.voucherPaid)}
                                </span>
                              )}
                              <span className="font-bold text-[#179642]">
                                Total Paid: {formatINR(paySum.totalPaid)}
                              </span>
                              <span
                                className={`font-bold ${
                                  paySum.dueAmount > 0.01 ? 'text-red-700' : 'text-slate-600'
                                }`}
                              >
                                Payable Due: {formatINR(paySum.dueAmount)}
                              </span>
                            </div>
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                );
              })()
            )}
          </div>
        </div>
      )}
    </div>
  );
};
