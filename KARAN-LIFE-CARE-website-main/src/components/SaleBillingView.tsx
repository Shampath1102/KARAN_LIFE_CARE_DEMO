import React, { useMemo, useState } from 'react';
import {
  Download,
  Eye,
  EyeOff,
  MessageCircle,
  Minus,
  Plus,
  Printer,
  Search,
  Trash2,
} from 'lucide-react';
import {
  BillType,
  ErpDatabase,
  InvoiceLine,
  PaymentMode,
  SaleInvoice,
} from '../types/erp';
import {
  buildWhatsAppShareUrl,
  computePartyBalance,
  extractStateCodeFromGstin,
  formatDateDisplay,
  formatExpiryDisplay,
  formatINR,
  formatNumber,
  generateId,
  getBatchClosingStock,
  getExpiryStatus,
  getTodayIso,
  sanitizeDecimalInput,
  sanitizeIntInput,
} from '../utils/formatters';
import { downloadSaleInvoicePdf } from '../services/invoicePdfExport';
import { ConfirmModal } from './ConfirmModal';

interface SaleBillingViewProps {
  db: ErpDatabase;
  onSaveInvoice: (invoice: SaleInvoice) => void;
  onDeleteInvoice: (invoiceId: string) => void;
  onPrintInvoice: (invoice: SaleInvoice) => void;
}

export const SaleBillingView: React.FC<SaleBillingViewProps> = ({
  db,
  onSaveInvoice,
  onDeleteInvoice,
  onPrintInvoice,
}) => {
  const [subTab, setSubTab] = useState<'new' | 'register'>('new');
  const [showProfit, setShowProfit] = useState(true);

  const customers = useMemo(
    () => db.parties.filter((p) => p.type === 'customer'),
    [db.parties]
  );

  const [partyId, setPartyId] = useState<string>(customers[0]?.id ?? '');
  const [date, setDate] = useState<string>(getTodayIso());
  const [billType, setBillType] = useState<BillType>('tax-invoice');
  const [paymentMode, setPaymentMode] = useState<PaymentMode>('Credit');
  const [lrNo, setLrNo] = useState<string>('');
  const [lrDate, setLrDate] = useState<string>('');
  const [cases, setCases] = useState<string>('');
  const [transport, setTransport] = useState<string>('');
  const [notes, setNotes] = useState<string>('');
  const [lines, setLines] = useState<InvoiceLine[]>([]);

  // Item & Batch Line Adder State
  const [itemSearch, setItemSearch] = useState('');
  const [selectedItemId, setSelectedItemId] = useState<string>(db.items[0]?.id ?? '');
  const [selectedBatchId, setSelectedBatchId] = useState<string>(
    db.items[0]?.batches[0]?.id ?? ''
  );
  const [qtyStr, setQtyStr] = useState<string>('10');
  const [freeQtyStr, setFreeQtyStr] = useState<string>('0');
  const [rateStr, setRateStr] = useState<string>(
    (db.items[0]?.batches[0]?.ptr ?? 0).toFixed(2)
  );
  const [discountPctStr, setDiscountPctStr] = useState<string>('0');
  const [autoDownloadPdf, setAutoDownloadPdf] = useState<boolean>(true);
  const [formMessage, setFormMessage] = useState<string>('');

  // Sales Register filter + Delete confirmation
  const [regSearch, setRegSearch] = useState('');
  const [pendingDelete, setPendingDelete] = useState<SaleInvoice | null>(null);

  const qty = Math.max(0, parseInt(qtyStr || '0', 10) || 0);
  const freeQty = Math.max(0, parseInt(freeQtyStr || '0', 10) || 0);
  const rate = Number(rateStr) || 0;
  const discountPct = Math.max(0, Math.min(100, Number(discountPctStr) || 0));

  const selectedParty = customers.find((c) => c.id === partyId) ?? customers[0];
  const companyStateCode = (
    db.company.stateCode || extractStateCodeFromGstin(db.company.gstin)
  )
    .trim()
    .padStart(2, '0');
  const partyStateCode = (
    selectedParty?.stateCode || extractStateCodeFromGstin(selectedParty?.gstin || '')
  )
    .trim()
    .padStart(2, '0');
  const isInterState = Boolean(selectedParty) && partyStateCode !== companyStateCode;

  const filteredItems = useMemo(() => {
    const q = itemSearch.trim().toLowerCase();
    if (!q) return db.items;
    return db.items.filter(
      (i) =>
        i.name.toLowerCase().includes(q) ||
        i.company.toLowerCase().includes(q) ||
        i.hsn.toLowerCase().includes(q) ||
        i.batches.some((b) => b.batchNo.toLowerCase().includes(q))
    );
  }, [db.items, itemSearch]);

  const activeItem =
    db.items.find((i) => i.id === selectedItemId) ?? filteredItems[0];

  const sortedBatches = useMemo(() => {
    if (!activeItem) return [];
    return [...activeItem.batches].sort((a, b) => a.expiry.localeCompare(b.expiry));
  }, [activeItem]);

  const activeBatch =
    sortedBatches.find((b) => b.id === selectedBatchId) ?? sortedBatches[0];

  const batchClosingStock = activeBatch ? getBatchClosingStock(activeBatch) : 0;
  const stagedFromBatch =
    activeBatch && billType !== 'credit-note'
      ? lines
          .filter((l) => l.batchId === activeBatch.id)
          .reduce((s, l) => s + l.qty + l.freeQty, 0)
      : 0;
  const availableClosingStock = Math.max(0, batchClosingStock - stagedFromBatch);

  const handleSelectItem = (newItemId: string) => {
    setSelectedItemId(newItemId);
    const itm = db.items.find((i) => i.id === newItemId);
    const firstBatch = itm
      ? [...itm.batches].sort((a, b) => a.expiry.localeCompare(b.expiry))[0]
      : undefined;
    if (firstBatch) {
      setSelectedBatchId(firstBatch.id);
      setRateStr(firstBatch.ptr.toFixed(2));
    } else {
      setSelectedBatchId('');
      setRateStr('0.00');
    }
  };

  const handleSelectBatch = (newBatchId: string) => {
    setSelectedBatchId(newBatchId);
    const bat = activeItem?.batches.find((b) => b.id === newBatchId);
    if (bat) setRateStr(bat.ptr.toFixed(2));
  };

  // Live preview of profit for the item currently staged before adding
  const previewCost = activeBatch
    ? +((qty + Math.max(0, freeQty)) * activeBatch.purchaseRate).toFixed(2)
    : 0;
  const previewTaxable = +(qty * rate * (1 - discountPct / 100)).toFixed(2);
  const previewProfit = +(previewTaxable - previewCost).toFixed(2);
  const previewMarginPct =
    previewTaxable > 0 ? +((previewProfit / previewTaxable) * 100).toFixed(1) : 0;

  const handleAddLine = () => {
    setFormMessage('');
    if (!activeItem || !activeBatch) {
      setFormMessage('Select a medicine with an active batch first.');
      return;
    }
    if (qty <= 0) {
      setFormMessage('Quantity must be greater than zero.');
      return;
    }

    const safeFree = Math.max(0, freeQty);
    const totalDispatch = qty + safeFree;
    if (billType !== 'credit-note') {
      if (availableClosingStock <= 0) {
        setFormMessage(
          `No closing stock available for batch ${activeBatch.batchNo} (Closing stock: ${batchClosingStock}).`
        );
        return;
      }
      if (totalDispatch > availableClosingStock) {
        setFormMessage(
          `Entered Qty + Free (${qty} + ${safeFree} = ${totalDispatch}) exceeds available closing stock (${availableClosingStock}) for batch ${activeBatch.batchNo}.`
        );
        return;
      }
    }

    const effectiveRate = +rate.toFixed(2);
    const disc = discountPct;
    const gross = qty * effectiveRate;
    const taxable = +(gross * (1 - disc / 100)).toFixed(2);
    const halfGstPct = (Number(activeItem.gstRate) || 0) / 2;
    const cgst = isInterState ? 0 : +(taxable * (halfGstPct / 100)).toFixed(2);
    const sgst = isInterState ? 0 : +(taxable * (halfGstPct / 100)).toFixed(2);
    const igst = isInterState
      ? +(taxable * ((Number(activeItem.gstRate) || 0) / 100)).toFixed(2)
      : 0;

    // Profit calculation: Taxable selling value minus purchase cost of total units dispatched (qty + freeQty)
    const purchaseRate = activeBatch.purchaseRate || 0;
    const costTotal = +((qty + safeFree) * purchaseRate).toFixed(2);
    const profitAmount = +(taxable - costTotal).toFixed(2);

    const newLine: InvoiceLine = {
      id: generateId('ln'),
      itemId: activeItem.id,
      itemName: activeItem.name,
      packing: activeItem.packing,
      mfg: activeItem.company,
      division: activeItem.rackLocation || 'KLC',
      hsn: activeItem.hsn,
      batchId: activeBatch.id,
      batchNo: activeBatch.batchNo,
      expiry: activeBatch.expiry,
      mrp: activeBatch.mrp,
      qty,
      freeQty: safeFree,
      rate: effectiveRate,
      purchaseRate,
      costTotal,
      profitAmount,
      discountPct: disc,
      gstRate: activeItem.gstRate,
      taxableAmount: taxable,
      cgstAmount: cgst,
      sgstAmount: sgst,
      igstAmount: igst,
      totalAmount: +(taxable + cgst + sgst + igst).toFixed(2),
    };

    setLines((prev) => [...prev, newLine]);
    const remainingAfterAdd = Math.max(0, availableClosingStock - totalDispatch);
    setQtyStr(
      billType === 'credit-note'
        ? '10'
        : String(remainingAfterAdd > 0 ? Math.min(10, remainingAfterAdd) : 0)
    );
    setFreeQtyStr('0');
    setDiscountPctStr('0');
  };

  const handleRemoveLine = (lineId: string) => {
    setLines((prev) => prev.filter((l) => l.id !== lineId));
  };

  const totals = useMemo(() => {
    const subTotal = +lines.reduce((s, l) => s + l.qty * l.rate, 0).toFixed(2);
    const taxableTotal = +lines.reduce((s, l) => s + l.taxableAmount, 0).toFixed(2);
    const totalDiscount = +(subTotal - taxableTotal).toFixed(2);
    const cgstTotal = +lines.reduce((s, l) => s + l.cgstAmount, 0).toFixed(2);
    const sgstTotal = +lines.reduce((s, l) => s + l.sgstAmount, 0).toFixed(2);
    const igstTotal = +lines.reduce((s, l) => s + l.igstAmount, 0).toFixed(2);
    const raw = taxableTotal + cgstTotal + sgstTotal + igstTotal;
    const grandTotal = Math.round(raw);
    const roundOff = +(grandTotal - raw).toFixed(2);

    const totalCost = +lines.reduce((s, l) => s + (l.costTotal ?? 0), 0).toFixed(2);
    const totalProfit = +lines.reduce((s, l) => s + (l.profitAmount ?? 0), 0).toFixed(2);
    const profitMarginPct =
      taxableTotal > 0 ? +((totalProfit / taxableTotal) * 100).toFixed(1) : 0;

    return {
      subTotal,
      totalDiscount,
      taxableTotal,
      cgstTotal,
      sgstTotal,
      igstTotal,
      roundOff,
      grandTotal,
      totalCost,
      totalProfit,
      profitMarginPct,
    };
  }, [lines]);

  const nextInvoiceNo = useMemo(() => {
    const prefix = billType === 'credit-note' ? 'CN/26-27/' : 'KLC/26-27/';
    const count =
      db.sales.filter((s) => s.invoiceNo.startsWith(prefix)).length + 1;
    return `${prefix}${String(count).padStart(3, '0')}`;
  }, [db.sales, billType]);

  const handleSaveBill = (andPrint: boolean) => {
    setFormMessage('');
    if (!selectedParty) {
      setFormMessage('Please select or add a customer party.');
      return;
    }
    if (lines.length === 0) {
      setFormMessage('Add at least one medicine line item to save the invoice.');
      return;
    }

    const now = new Date().toISOString();
    const invoice: SaleInvoice = {
      id: generateId('inv'),
      invoiceNo: nextInvoiceNo,
      date,
      billType,
      paymentMode,
      partyId: selectedParty.id,
      partyName: selectedParty.name,
      partyGstin: selectedParty.gstin,
      partyDlNo: selectedParty.dlNo,
      partyAddress: selectedParty.address,
      partyStateCode: selectedParty.stateCode || '33',
      partyPhone: selectedParty.phone,
      isInterState,
      lines,
      subTotal: totals.subTotal,
      totalDiscount: totals.totalDiscount,
      taxableTotal: totals.taxableTotal,
      cgstTotal: totals.cgstTotal,
      sgstTotal: totals.sgstTotal,
      igstTotal: totals.igstTotal,
      roundOff: totals.roundOff,
      grandTotal: totals.grandTotal,
      totalCost: totals.totalCost,
      totalProfit: totals.totalProfit,
      paidAmount: paymentMode === 'Credit' ? 0 : totals.grandTotal,
      lrNo: lrNo.trim() || undefined,
      lrDate: lrDate || undefined,
      cases: cases.trim() || undefined,
      transport: transport.trim() || undefined,
      notes: notes.trim(),
      createdAt: now,
      updatedAt: now,
    };

    onSaveInvoice(invoice);
    setLines([]);
    setLrNo('');
    setLrDate('');
    setCases('');
    setTransport('');
    setNotes('');
    if (autoDownloadPdf) {
      void downloadSaleInvoicePdf(invoice, db.company, selectedParty, db.items);
    }
    setFormMessage(
      `Saved ${invoice.invoiceNo} (${formatINR(invoice.grandTotal)})${
        autoDownloadPdf ? ' · PDF copy downloaded' : ''
      }`
    );
    if (andPrint) {
      onPrintInvoice(invoice);
    }
  };

  const filteredSales = useMemo(() => {
    const q = regSearch.trim().toLowerCase();
    if (!q) return db.sales;
    return db.sales.filter(
      (s) =>
        s.invoiceNo.toLowerCase().includes(q) ||
        s.partyName.toLowerCase().includes(q) ||
        s.paymentMode.toLowerCase().includes(q)
    );
  }, [db.sales, regSearch]);

  const partyBalance = selectedParty
    ? computePartyBalance(selectedParty, db.sales, db.purchases, db.vouchers)
    : 0;

  return (
    <div className="space-y-5">
      {/* Segmented View Switcher + Profit Privacy Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => setSubTab('new')}
            className={`min-h-[40px] rounded-md px-4 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              subTab === 'new'
                ? 'bg-white text-[#0B2A63] shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            New Sale Bill
          </button>
          <button
            type="button"
            onClick={() => setSubTab('register')}
            className={`min-h-[40px] rounded-md px-4 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              subTab === 'register'
                ? 'bg-white text-[#0B2A63] shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Sales Register ({db.sales.length})
          </button>
        </div>

        {subTab === 'new' && (
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setShowProfit((v) => !v)}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              {showProfit ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              <span>{showProfit ? 'Hide Profit' : 'Show Profit'}</span>
            </button>
            <div className="text-xs text-slate-500 font-mono tabular-nums">
              Next Bill: <strong className="text-[#0B2A63]">{nextInvoiceNo}</strong>
            </div>
          </div>
        )}
      </div>

      {subTab === 'new' ? (
        <div className="space-y-5">
          {/* Bill Header */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
              <div className="md:col-span-5">
                <label className="mb-1.5 block text-xs font-semibold text-slate-600">
                  Customer / Medical Shop
                </label>
                <select
                  value={selectedParty?.id ?? ''}
                  onChange={(e) => setPartyId(e.target.value)}
                  className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-900 focus:border-[#0B2A63] focus:outline-none"
                >
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} {c.gstin ? `(${c.gstin})` : ''}
                    </option>
                  ))}
                </select>
                {selectedParty && (
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
                    <span>
                      D.L.: <strong className="font-mono">{selectedParty.dlNo || 'N/A'}</strong>
                    </span>
                    <span>·</span>
                    <span>
                      Supply: <strong>{isInterState ? 'IGST (Inter-State)' : 'CGST + SGST (TN)'}</strong>
                    </span>
                    <span>·</span>
                    <span>
                      Balance:{' '}
                      <strong className="font-mono text-[#0B2A63] tabular-nums">
                        {formatINR(partyBalance)}
                      </strong>
                    </span>
                  </div>
                )}
              </div>

              <div className="md:col-span-2">
                <label className="mb-1.5 block text-xs font-semibold text-slate-600">
                  Bill Date
                </label>
                <input
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="min-h-[44px] w-full rounded-lg border border-slate-300 px-3 font-mono text-sm text-slate-900 focus:border-[#0B2A63] focus:outline-none"
                />
              </div>

              <div className="md:col-span-3">
                <label className="mb-1.5 block text-xs font-semibold text-slate-600">
                  Bill Type
                </label>
                <select
                  value={billType}
                  onChange={(e) => setBillType(e.target.value as BillType)}
                  className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#0B2A63] focus:outline-none"
                >
                  <option value="tax-invoice">GST Tax Invoice (B2B)</option>
                  <option value="retail-bill">Retail Bill (B2C)</option>
                  <option value="credit-note">Credit Note / Sales Return</option>
                </select>
              </div>

              <div className="md:col-span-2">
                <label className="mb-1.5 block text-xs font-semibold text-slate-600">
                  Payment Mode
                </label>
                <select
                  value={paymentMode}
                  onChange={(e) => setPaymentMode(e.target.value as PaymentMode)}
                  className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#0B2A63] focus:outline-none"
                >
                  <option value="Credit">Credit</option>
                  <option value="Cash">Cash</option>
                  <option value="UPI">UPI</option>
                  <option value="Bank / NEFT">Bank / NEFT</option>
                  <option value="Cheque">Cheque</option>
                </select>
              </div>
            </div>

            {/* Optional Dispatch / Transport Details (printed in Horizontal GST Invoice header) */}
            <div className="mt-3 grid grid-cols-1 gap-3 border-t border-slate-100 pt-3 sm:grid-cols-4">
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-500">
                  L.R. No. (Optional)
                </label>
                <input
                  type="text"
                  value={lrNo}
                  onChange={(e) => setLrNo(e.target.value)}
                  placeholder="e.g. 1086919140"
                  className="min-h-[38px] w-full rounded-lg border border-slate-200 px-3 font-mono text-xs text-slate-900 focus:border-[#0B2A63] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-500">
                  L.R. / Dispatch Date
                </label>
                <input
                  type="date"
                  value={lrDate}
                  onChange={(e) => setLrDate(e.target.value)}
                  className="min-h-[38px] w-full rounded-lg border border-slate-200 px-3 font-mono text-xs text-slate-900 focus:border-[#0B2A63] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-500">
                  Cases / Boxes
                </label>
                <input
                  type="text"
                  value={cases}
                  onChange={(e) => setCases(e.target.value)}
                  placeholder="e.g. 2"
                  className="min-h-[38px] w-full rounded-lg border border-slate-200 px-3 font-mono text-xs text-slate-900 focus:border-[#0B2A63] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-500">
                  Transport
                </label>
                <input
                  type="text"
                  value={transport}
                  onChange={(e) => setTransport(e.target.value)}
                  placeholder="e.g. VRL / TCI / Local Van"
                  className="min-h-[38px] w-full rounded-lg border border-slate-200 px-3 text-xs text-slate-900 focus:border-[#0B2A63] focus:outline-none"
                />
              </div>
            </div>
          </div>

          {/* Item + Batch Picker (Touch & Keyboard Friendly) */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900">Add Medicine &amp; Batch</h3>
              <div className="relative w-full sm:w-72">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={itemSearch}
                  onChange={(e) => {
                    setItemSearch(e.target.value);
                    const q = e.target.value.trim().toLowerCase();
                    const first = db.items.find(
                      (i) =>
                        i.name.toLowerCase().includes(q) ||
                        i.company.toLowerCase().includes(q) ||
                        i.batches.some((b) => b.batchNo.toLowerCase().includes(q))
                    );
                    if (first) handleSelectItem(first.id);
                  }}
                  placeholder="Filter medicine, mfg, batch..."
                  className="min-h-[42px] w-full rounded-lg border border-slate-300 pl-9 pr-3 text-xs text-slate-900 focus:border-[#0B2A63] focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-12 md:items-end">
              <div className="md:col-span-4">
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Medicine / Product
                </label>
                <select
                  value={activeItem?.id ?? ''}
                  onChange={(e) => handleSelectItem(e.target.value)}
                  className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#0B2A63] focus:outline-none"
                >
                  {filteredItems.length === 0 ? (
                    <option value="">
                      No medicines in stock yet — add via Purchase Entry or Stock &amp; Batches
                    </option>
                  ) : (
                    filteredItems.map((itm) => (
                      <option key={itm.id} value={itm.id}>
                        {itm.name} ({itm.packing}) — {itm.company}
                      </option>
                    ))
                  )}
                </select>
              </div>

              <div className="md:col-span-3">
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Batch (FEFO Order)
                </label>
                <select
                  value={activeBatch?.id ?? ''}
                  onChange={(e) => handleSelectBatch(e.target.value)}
                  className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-xs text-slate-900 focus:border-[#0B2A63] focus:outline-none"
                >
                  {sortedBatches.map((b) => {
                    const expStat = getExpiryStatus(b.expiry);
                    const closing = getBatchClosingStock(b);
                    return (
                      <option key={b.id} value={b.id}>
                        {b.batchNo} · Exp {formatExpiryDisplay(b.expiry)} · Closing {closing} ({b.qty}+{b.freeQty}F)
                        {expStat === 'expired' ? ' [EXPIRED]' : ''}
                      </option>
                    );
                  })}
                </select>
              </div>

              {/* Manual Qty with Touch Stepper */}
              <div className="md:col-span-2">
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Qty {billType !== 'credit-note' && activeBatch ? `(Max ${availableClosingStock})` : ''}
                </label>
                <div className="flex items-center">
                  <button
                    type="button"
                    onClick={() => setQtyStr(String(Math.max(1, qty - 1)))}
                    className="flex min-h-[44px] w-10 shrink-0 items-center justify-center rounded-l-lg border border-r-0 border-slate-300 bg-slate-50 text-slate-700 hover:bg-slate-100"
                    aria-label="Decrease quantity"
                  >
                    <Minus className="h-3.5 w-3.5" />
                  </button>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={qtyStr}
                    onFocus={(e) => e.currentTarget.select()}
                    onChange={(e) => setQtyStr(sanitizeIntInput(e.target.value))}
                    onBlur={() => {
                      if (!qtyStr) setQtyStr('0');
                    }}
                    placeholder="0"
                    className="min-h-[44px] w-full border border-slate-300 px-2 text-center font-mono text-sm text-slate-900 tabular-nums focus:border-[#0B2A63] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const next =
                        billType === 'credit-note'
                          ? qty + 1
                          : Math.min(Math.max(0, availableClosingStock - freeQty), qty + 1);
                      setQtyStr(String(next));
                    }}
                    className="flex min-h-[44px] w-10 shrink-0 items-center justify-center rounded-r-lg border border-l-0 border-slate-300 bg-slate-50 text-slate-700 hover:bg-slate-100"
                    aria-label="Increase quantity"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <div className="md:col-span-1">
                <label className="mb-1 block text-xs font-semibold text-slate-600">Free</label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={freeQtyStr}
                  onFocus={(e) => e.currentTarget.select()}
                  onChange={(e) => setFreeQtyStr(sanitizeIntInput(e.target.value))}
                  onBlur={() => {
                    if (!freeQtyStr) setFreeQtyStr('0');
                  }}
                  placeholder="0"
                  className="min-h-[44px] w-full rounded-lg border border-slate-300 px-2 text-right font-mono text-sm text-slate-900 tabular-nums focus:border-[#0B2A63] focus:outline-none"
                />
              </div>

              <div className="md:col-span-1">
                <label className="mb-1 block text-xs font-semibold text-slate-600">Rate</label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={rateStr}
                  onFocus={(e) => e.currentTarget.select()}
                  onChange={(e) => setRateStr(sanitizeDecimalInput(e.target.value))}
                  onBlur={() => setRateStr((Number(rateStr) || 0).toFixed(2))}
                  placeholder="0.00"
                  className="min-h-[44px] w-full rounded-lg border border-slate-300 px-2 text-right font-mono text-sm text-slate-900 tabular-nums focus:border-[#0B2A63] focus:outline-none"
                />
              </div>

              <div className="md:col-span-1">
                <label className="mb-1 block text-xs font-semibold text-slate-600">Disc%</label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={discountPctStr}
                  onFocus={(e) => e.currentTarget.select()}
                  onChange={(e) => setDiscountPctStr(sanitizeDecimalInput(e.target.value))}
                  onBlur={() =>
                    setDiscountPctStr(
                      String(Math.max(0, Math.min(100, Number(discountPctStr) || 0)))
                    )
                  }
                  placeholder="0"
                  className="min-h-[44px] w-full rounded-lg border border-slate-300 px-2 text-right font-mono text-sm text-slate-900 tabular-nums focus:border-[#0B2A63] focus:outline-none"
                />
              </div>
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
              {activeBatch ? (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 font-mono tabular-nums">
                  <span>MRP: {formatINR(activeBatch.mrp)}</span>
                  <span>PTR: {formatINR(activeBatch.ptr)}</span>
                  <span>Pur.Cost: {formatINR(activeBatch.purchaseRate)}</span>
                  <span>GST: {activeItem?.gstRate}%</span>
                  <span
                    className={`font-semibold ${
                      billType !== 'credit-note' && qty + freeQty > availableClosingStock
                        ? 'text-red-600'
                        : 'text-[#0B2A63]'
                    }`}
                  >
                    Closing Stk: {batchClosingStock} ({activeBatch.qty} Pur + {activeBatch.freeQty} Free) · Avail: {availableClosingStock}
                  </span>
                  {showProfit && (
                    <span
                      className={`font-semibold ${
                        previewProfit >= 0 ? 'text-[#179642]' : 'text-red-600'
                      }`}
                    >
                      Est. Profit: {formatINR(previewProfit)} ({previewMarginPct}%)
                    </span>
                  )}
                </div>
              ) : (
                <div />
              )}

              <button
                type="button"
                onClick={handleAddLine}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg bg-[#179642] px-5 py-2 text-xs font-semibold text-white hover:bg-[#137c36] whitespace-nowrap"
              >
                <Plus className="h-4 w-4" />
                <span>Add Item to Bill</span>
              </button>
            </div>

            {formMessage && (
              <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-[#0B2A63]">
                {formMessage}
              </div>
            )}
          </div>

          {/* Draft Invoice Lines Table */}
          <div className="rounded-xl border border-slate-200 bg-white">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <th className="px-2.5 py-2.5 font-semibold">Sno</th>
                    <th className="px-2.5 py-2.5 font-semibold">HSN</th>
                    <th className="px-2.5 py-2.5 font-semibold">Product Name / Pack</th>
                    <th className="px-2.5 py-2.5 font-semibold">MFG</th>
                    <th className="px-2.5 py-2.5 font-semibold">Batch</th>
                    <th className="px-2.5 py-2.5 font-semibold">Exp</th>
                    <th className="px-2.5 py-2.5 text-right font-semibold">Qty</th>
                    <th className="px-2.5 py-2.5 text-right font-semibold">Free</th>
                    <th className="px-2.5 py-2.5 text-right font-semibold">M.R.P.</th>
                    <th className="px-2.5 py-2.5 text-right font-semibold">Rate</th>
                    <th className="px-2.5 py-2.5 text-right font-semibold">Dis%</th>
                    <th className="px-2.5 py-2.5 text-right font-semibold">Taxable</th>
                    <th className="px-2.5 py-2.5 text-right font-semibold">GST%</th>
                    <th className="px-2.5 py-2.5 text-right font-semibold">Tax Amt</th>
                    <th className="px-2.5 py-2.5 text-right font-semibold">Amount</th>
                    {showProfit && (
                      <th className="px-2.5 py-2.5 text-right font-semibold">Profit (₹ / %)</th>
                    )}
                    <th className="px-2.5 py-2.5"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {lines.length === 0 ? (
                    <tr>
                      <td colSpan={showProfit ? 17 : 16} className="px-4 py-8 text-center text-slate-500">
                        No medicines added to this bill yet. Select a medicine &amp; batch above and tap <strong>Add Item to Bill</strong>.
                      </td>
                    </tr>
                  ) : (
                    lines.map((l, idx) => {
                      const lineProfit = l.profitAmount ?? 0;
                      const lineMargin =
                        l.taxableAmount > 0
                          ? ((lineProfit / l.taxableAmount) * 100).toFixed(1)
                          : '0.0';
                      const lineTax = +(l.cgstAmount + l.sgstAmount + l.igstAmount).toFixed(2);
                      return (
                        <tr key={l.id} className="hover:bg-slate-50">
                          <td className="px-2.5 py-2 font-mono tabular-nums">{idx + 1}</td>
                          <td className="px-2.5 py-2 font-mono text-slate-600 tabular-nums">
                            {l.hsn}
                          </td>
                          <td className="px-2.5 py-2">
                            <div className="font-semibold text-slate-900">{l.itemName}</div>
                            <div className="text-[11px] text-slate-500">{l.packing}</div>
                          </td>
                          <td className="px-2.5 py-2 text-[11px] text-slate-600">
                            {l.mfg || '-'}
                          </td>
                          <td className="px-2.5 py-2 font-mono tabular-nums">{l.batchNo}</td>
                          <td className="px-2.5 py-2 font-mono tabular-nums">
                            {formatExpiryDisplay(l.expiry)}
                          </td>
                          <td className="px-2.5 py-2 text-right font-mono font-semibold tabular-nums">
                            {l.qty}
                          </td>
                          <td className="px-2.5 py-2 text-right font-mono tabular-nums">
                            {l.freeQty}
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
                          <td className="px-2.5 py-2 text-right font-mono font-bold text-slate-900 tabular-nums">
                            {formatNumber(l.totalAmount)}
                          </td>
                          {showProfit && (
                            <td
                              className={`px-2.5 py-2 text-right font-mono font-semibold tabular-nums ${
                                lineProfit >= 0 ? 'text-[#179642]' : 'text-red-600'
                              }`}
                            >
                              {formatNumber(lineProfit)} ({lineMargin}%)
                            </td>
                          )}
                          <td className="px-2.5 py-2 text-right">
                            <button
                              type="button"
                              onClick={() => handleRemoveLine(l.id)}
                              className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                              aria-label="Remove line"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Bill Profit Banner */}
            {showProfit && lines.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-emerald-50/60 px-5 py-3 text-xs">
                <span className="font-semibold text-slate-700">
                  Live Bill Profit Analysis (Excl. GST Cost vs Selling Value)
                </span>
                <div className="flex flex-wrap items-center gap-4 font-mono tabular-nums">
                  <span className="text-slate-600">
                    Purchase Cost: <strong>{formatINR(totals.totalCost)}</strong>
                  </span>
                  <span className="text-slate-600">
                    Taxable Sale: <strong>{formatINR(totals.taxableTotal)}</strong>
                  </span>
                  <span
                    className={`text-sm font-bold ${
                      totals.totalProfit >= 0 ? 'text-[#179642]' : 'text-red-600'
                    }`}
                  >
                    Net Profit: {formatINR(totals.totalProfit)} ({totals.profitMarginPct}%)
                  </span>
                </div>
              </div>
            )}

            {/* Bill Footer Summary & Save Actions */}
            <div className="flex flex-col justify-between gap-4 border-t border-slate-200 bg-slate-50/70 p-5 md:flex-row md:items-end">
              <div className="w-full md:max-w-sm">
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Delivery / Remarks
                </label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Optional van route, LR no, or payment ref"
                  className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:border-[#0B2A63] focus:outline-none"
                />
              </div>

              <div className="flex flex-col items-end gap-3">
                <div className="flex flex-wrap items-center justify-end gap-x-5 gap-y-1 text-xs text-slate-600 font-mono tabular-nums">
                  <span>Taxable: {formatINR(totals.taxableTotal)}</span>
                  {!isInterState ? (
                    <>
                      <span>CGST: {formatINR(totals.cgstTotal)}</span>
                      <span>SGST: {formatINR(totals.sgstTotal)}</span>
                    </>
                  ) : (
                    <span>IGST: {formatINR(totals.igstTotal)}</span>
                  )}
                  <span className="text-base font-bold text-[#0B2A63]">
                    Net Payable: {formatINR(totals.grandTotal)}
                  </span>
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2.5">
                  <label className="mr-1 inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 select-none">
                    <input
                      type="checkbox"
                      checked={autoDownloadPdf}
                      onChange={(e) => setAutoDownloadPdf(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-[#0B2A63] focus:ring-[#0B2A63]"
                    />
                    <span>Auto-download PDF copy on save</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => setLines([])}
                    className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Clear Lines
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSaveBill(false)}
                    className="min-h-[44px] rounded-lg border border-[#0B2A63] bg-white px-4 py-2 text-xs font-semibold text-[#0B2A63] hover:bg-slate-50"
                  >
                    Save Bill
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSaveBill(true)}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#0B2A63] px-5 py-2 text-xs font-semibold text-white hover:bg-[#08204c]"
                  >
                    <Printer className="h-4 w-4" />
                    <span>Save &amp; Print A4 / WhatsApp</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : (
        /* Sales Register */
        <div className="rounded-xl border border-slate-200 bg-white">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5">
            <h3 className="text-sm font-bold text-slate-900">All Sale Bills &amp; Credit Notes</h3>
            <div className="relative w-full sm:w-72">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={regSearch}
                onChange={(e) => setRegSearch(e.target.value)}
                placeholder="Search invoice no, customer..."
                className="min-h-[40px] w-full rounded-lg border border-slate-300 pl-9 pr-3 text-xs text-slate-900 focus:border-[#0B2A63] focus:outline-none"
              />
            </div>
          </div>

          {filteredSales.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              No matching invoices found.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <th className="px-4 py-2.5 font-semibold">Invoice No</th>
                    <th className="px-4 py-2.5 font-semibold">Date</th>
                    <th className="px-4 py-2.5 font-semibold">Party Name</th>
                    <th className="px-4 py-2.5 font-semibold">Mode</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Grand Total</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Profit</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredSales.map((inv) => {
                    const cust = db.parties.find((p) => p.id === inv.partyId);
                    const waUrl = buildWhatsAppShareUrl(inv, db.company, cust?.phone || inv.partyPhone);
                    return (
                      <tr key={inv.id} className="hover:bg-slate-50">
                        <td className="px-4 py-2.5 font-mono font-semibold text-[#0B2A63] tabular-nums">
                          {inv.invoiceNo}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-slate-600 tabular-nums">
                          {formatDateDisplay(inv.date)}
                        </td>
                        <td className="px-4 py-2.5 font-medium text-slate-900">
                          {inv.partyName}
                        </td>
                        <td className="px-4 py-2.5 text-slate-600">{inv.paymentMode}</td>
                        <td className="px-4 py-2.5 text-right font-mono font-bold text-slate-900 tabular-nums">
                          {formatINR(inv.grandTotal)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono font-semibold text-[#179642] tabular-nums">
                          {inv.totalProfit !== undefined ? formatINR(inv.totalProfit) : '-'}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <a
                              href={waUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex min-h-[36px] items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-[#179642] hover:bg-emerald-100"
                              title="Share on WhatsApp"
                            >
                              <MessageCircle className="h-3.5 w-3.5" />
                              <span className="hidden sm:inline">WhatsApp</span>
                            </a>
                            <button
                              type="button"
                              onClick={() => void downloadSaleInvoicePdf(inv, db.company, cust, db.items)}
                              className="inline-flex min-h-[36px] items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-[#0B2A63] hover:bg-slate-100"
                              title="Download PDF copy"
                            >
                              <Download className="h-3.5 w-3.5" />
                              <span>PDF</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => onPrintInvoice(inv)}
                              className="inline-flex min-h-[36px] items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                            >
                              <Printer className="h-3.5 w-3.5" />
                              <span>Print</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setPendingDelete(inv)}
                              className="inline-flex min-h-[36px] items-center rounded-md border border-red-200 px-2 py-1 text-xs font-medium text-red-600 hover:bg-red-50"
                              aria-label="Delete invoice"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      <ConfirmModal
        open={Boolean(pendingDelete)}
        title={`Delete Invoice ${pendingDelete?.invoiceNo ?? ''}?`}
        description="Deleting this invoice will restore the billed medicine quantities back to their respective batches and remove it from the party ledger."
        confirmLabel="Delete Invoice"
        tone="danger"
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => {
          if (pendingDelete) onDeleteInvoice(pendingDelete.id);
          setPendingDelete(null);
        }}
      />
    </div>
  );
};
