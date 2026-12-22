import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Download,
  Eye,
  EyeOff,
  MessageCircle,
  Minus,
  Pencil,
  Plus,
  Printer,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  BillType,
  ErpDatabase,
  InvoiceLine,
  PaymentMode,
  PaymentStatus,
  SaleInvoice,
} from '../types/erp';
import {
  buildWhatsAppShareUrl,
  computeNextSequentialInvoiceNo,
  computePartyBalance,
  extractStateCodeFromGstin,
  formatDateDisplay,
  formatExpiryDisplay,
  formatINR,
  formatNumber,
  generateId,
  getBatchClosingStock,
  getExpiryStatus,
  getSaleBillPaymentSummary,
  getTodayIso,
  incrementFormattedNumber,
  sanitizeDecimalInput,
  sanitizeIntInput,
} from '../utils/formatters';
import { downloadSaleInvoicePdf } from '../services/invoicePdfExport';
import { ConfirmModal } from './ConfirmModal';

export interface EditSaleDraft {
  invoiceId: string;
  returnToInvoices?: boolean;
  key: number;
}

interface SaleBillingViewProps {
  db: ErpDatabase;
  initialEditInvoice?: EditSaleDraft | null;
  onConsumeEditInvoice?: () => void;
  onReturnToInvoices?: () => void;
  onSaveInvoice: (invoice: SaleInvoice) => void;
  onUpdateInvoice: (invoice: SaleInvoice) => void;
  onDeleteInvoice: (invoiceId: string) => void;
  onPrintInvoice: (invoice: SaleInvoice) => void;
}

function recalculateSaleLineTax(line: InvoiceLine, interState: boolean): InvoiceLine {
  const gross = line.qty * line.rate;
  const taxable = +(gross * (1 - line.discountPct / 100)).toFixed(2);
  const halfGstPct = (Number(line.gstRate) || 0) / 2;
  const cgst = interState ? 0 : +(taxable * (halfGstPct / 100)).toFixed(2);
  const sgst = interState ? 0 : +(taxable * (halfGstPct / 100)).toFixed(2);
  const igst = interState
    ? +(taxable * ((Number(line.gstRate) || 0) / 100)).toFixed(2)
    : 0;
  const costTotal = line.costTotal ?? +((line.qty + line.freeQty) * (line.purchaseRate ?? 0)).toFixed(2);
  const profitAmount = +(taxable - costTotal).toFixed(2);
  return {
    ...line,
    taxableAmount: taxable,
    cgstAmount: cgst,
    sgstAmount: sgst,
    igstAmount: igst,
    totalAmount: +(taxable + cgst + sgst + igst).toFixed(2),
    costTotal,
    profitAmount,
  };
}

export const SaleBillingView: React.FC<SaleBillingViewProps> = ({
  db,
  initialEditInvoice,
  onConsumeEditInvoice,
  onReturnToInvoices,
  onSaveInvoice,
  onUpdateInvoice,
  onDeleteInvoice,
  onPrintInvoice,
}) => {
  const [subTab, setSubTab] = useState<'new' | 'register'>('new');
  const [showProfit, setShowProfit] = useState(true);

  const customers = useMemo(
    () => db.parties.filter((p) => p.type === 'customer'),
    [db.parties]
  );

  const [editingInvoice, setEditingInvoice] = useState<SaleInvoice | null>(null);
  const [returnToInvoicesAfterEdit, setReturnToInvoicesAfterEdit] = useState(false);
  const [editingLineId, setEditingLineId] = useState<string | null>(null);
  const [invoiceNoMode, setInvoiceNoMode] = useState<'auto' | 'manual'>('auto');
  const [manualInvoiceNo, setManualInvoiceNo] = useState<string>('');
  const [customAutoSeed, setCustomAutoSeed] = useState<string>('');
  const [partyId, setPartyId] = useState<string>(customers[0]?.id ?? '');
  const [date, setDate] = useState<string>(getTodayIso());
  const [billType, setBillType] = useState<BillType>('tax-invoice');
  const [paymentMode, setPaymentMode] = useState<PaymentMode>('Credit');
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatus>('credit');
  const [partialPaidStr, setPartialPaidStr] = useState<string>('');
  const [lrNo, setLrNo] = useState<string>('');
  const [lrDate, setLrDate] = useState<string>('');
  const [cases, setCases] = useState<string>('');
  const [transport, setTransport] = useState<string>('');
  const [notes, setNotes] = useState<string>('');
  const [lines, setLines] = useState<InvoiceLine[]>([]);

  const lineFormRef = useRef<HTMLDivElement | null>(null);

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
  const [registerFeedback, setRegisterFeedback] = useState<string>('');

  // Sales Register filter + Delete confirmation
  const [regSearch, setRegSearch] = useState('');
  const [pendingDelete, setPendingDelete] = useState<SaleInvoice | null>(null);

  const qty = Math.max(0, parseInt(qtyStr || '0', 10) || 0);
  const freeQty = Math.max(0, parseInt(freeQtyStr || '0', 10) || 0);
  const rate = Number(rateStr) || 0;
  const discountPct = Math.max(0, Math.min(100, Number(discountPctStr) || 0));

  const selectedParty =
    customers.find((c) => c.id === partyId) ??
    (editingInvoice && editingInvoice.partyId === partyId ? undefined : customers[0]);

  const companyStateCode = (
    db.company.stateCode || extractStateCodeFromGstin(db.company.gstin)
  )
    .trim()
    .padStart(2, '0');
  const partyStateCode = (
    selectedParty?.stateCode ||
    extractStateCodeFromGstin(selectedParty?.gstin || '') ||
    editingInvoice?.partyStateCode ||
    companyStateCode
  )
    .trim()
    .padStart(2, '0');
  const isInterState = selectedParty
    ? partyStateCode !== companyStateCode
    : editingInvoice?.isInterState ?? false;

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

  // When editing an existing invoice, restore its original stock effect into the available pool
  const originalInvoiceBatchUnits = useMemo(() => {
    if (!editingInvoice || !activeBatch) return 0;
    const matched = editingInvoice.lines.filter(
      (l) =>
        l.batchId === activeBatch.id ||
        (l.itemId === activeBatch.itemId &&
          l.batchNo.trim().toUpperCase() === activeBatch.batchNo.trim().toUpperCase())
    );
    const units = matched.reduce((s, l) => s + l.qty + l.freeQty, 0);
    return editingInvoice.billType === 'credit-note' ? -units : units;
  }, [editingInvoice, activeBatch]);

  const effectiveBatchStock = Math.max(0, batchClosingStock + originalInvoiceBatchUnits);

  const stagedFromBatch =
    activeBatch && billType !== 'credit-note'
      ? lines
          .filter(
            (l) =>
              l.id !== editingLineId &&
              (l.batchId === activeBatch.id ||
                (l.itemId === activeBatch.itemId &&
                  l.batchNo.trim().toUpperCase() ===
                    activeBatch.batchNo.trim().toUpperCase()))
          )
          .reduce((s, l) => s + l.qty + l.freeQty, 0)
      : 0;
  const availableClosingStock = Math.max(0, effectiveBatchStock - stagedFromBatch);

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

  const handleCustomerChange = (newPartyId: string) => {
    setPartyId(newPartyId);
    const nextParty = customers.find((c) => c.id === newPartyId);
    const nextStateCode = (
      nextParty?.stateCode || extractStateCodeFromGstin(nextParty?.gstin || '')
    )
      .trim()
      .padStart(2, '0');
    const nextInterState = Boolean(nextParty) && nextStateCode !== companyStateCode;
    setLines((prev) => prev.map((l) => recalculateSaleLineTax(l, nextInterState)));
  };

  const resetSaleForm = () => {
    setEditingInvoice(null);
    setEditingLineId(null);
    setPartyId(customers[0]?.id ?? '');
    setDate(getTodayIso());
    setBillType('tax-invoice');
    setPaymentMode('Credit');
    setPaymentStatus('credit');
    setPartialPaidStr('');
    setLrNo('');
    setLrDate('');
    setCases('');
    setTransport('');
    setNotes('');
    setLines([]);
    setQtyStr('10');
    setFreeQtyStr('0');
    setDiscountPctStr('0');
  };

  const handleStartEditInvoice = (invoice: SaleInvoice, returnToInvoices = false) => {
    const paySummary = getSaleBillPaymentSummary(invoice, db.vouchers);
    setEditingInvoice(invoice);
    setReturnToInvoicesAfterEdit(returnToInvoices);
    setEditingLineId(null);
    setManualInvoiceNo(invoice.invoiceNo);
    setPartyId(invoice.partyId);
    setDate(invoice.date);
    setBillType(invoice.billType);
    setPaymentMode(invoice.paymentMode);
    setPaymentStatus(
      invoice.billType === 'credit-note'
        ? 'paid'
        : invoice.paymentStatus ?? paySummary.status
    );
    setPartialPaidStr(
      (invoice.paymentStatus ?? paySummary.status) === 'partial'
        ? String(invoice.paidAmount || '')
        : ''
    );
    setLrNo(invoice.lrNo ?? '');
    setLrDate(invoice.lrDate ?? '');
    setCases(invoice.cases ?? '');
    setTransport(invoice.transport ?? '');
    setNotes(invoice.notes ?? '');
    setLines(invoice.lines.map((l) => ({ ...l })));
    setFormMessage('');
    setRegisterFeedback('');
    setSubTab('new');
  };

  useEffect(() => {
    if (!initialEditInvoice) return;
    const target = db.sales.find((s) => s.id === initialEditInvoice.invoiceId);
    if (target) {
      handleStartEditInvoice(target, Boolean(initialEditInvoice.returnToInvoices));
    }
    onConsumeEditInvoice?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialEditInvoice?.key]);

  const handleCancelEditInvoice = (returnToRegister = true) => {
    const shouldReturnToInvoices = returnToRegister && returnToInvoicesAfterEdit;
    resetSaleForm();
    setReturnToInvoicesAfterEdit(false);
    setFormMessage('');
    if (shouldReturnToInvoices && onReturnToInvoices) {
      onReturnToInvoices();
      return;
    }
    if (returnToRegister) {
      setSubTab('register');
    }
  };

  const handleStartEditLine = (line: InvoiceLine) => {
    setEditingLineId(line.id);
    setFormMessage('');
    setItemSearch('');
    const matchedItem = db.items.find((i) => i.id === line.itemId);
    if (matchedItem) {
      setSelectedItemId(matchedItem.id);
      const matchedBatch =
        matchedItem.batches.find((b) => b.id === line.batchId) ??
        matchedItem.batches.find(
          (b) => b.batchNo.trim().toUpperCase() === line.batchNo.trim().toUpperCase()
        ) ??
        matchedItem.batches[0];
      if (matchedBatch) {
        setSelectedBatchId(matchedBatch.id);
      }
    }
    setQtyStr(String(line.qty));
    setFreeQtyStr(String(line.freeQty));
    setRateStr(line.rate.toFixed(2));
    setDiscountPctStr(String(line.discountPct));
    lineFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };

  const handleCancelEditLine = () => {
    setEditingLineId(null);
    setQtyStr('10');
    setFreeQtyStr('0');
    setDiscountPctStr('0');
    if (activeBatch) {
      setRateStr(activeBatch.ptr.toFixed(2));
    }
    setFormMessage('');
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

    const builtLine: InvoiceLine = {
      id: editingLineId ?? generateId('ln'),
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

    if (editingLineId) {
      setLines((prev) =>
        prev.map((l) => (l.id === editingLineId ? builtLine : l))
      );
      setEditingLineId(null);
      setQtyStr('10');
      setFreeQtyStr('0');
      setDiscountPctStr('0');
      setFormMessage(`Updated line ${builtLine.itemName} (${builtLine.batchNo}).`);
      return;
    }

    setLines((prev) => [...prev, builtLine]);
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
    if (editingLineId === lineId) {
      handleCancelEditLine();
    }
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

  const autoInvoiceNo = useMemo(
    () => computeNextSequentialInvoiceNo(db.sales, billType, customAutoSeed || null),
    [db.sales, billType, customAutoSeed]
  );

  const effectiveInvoiceNo = editingInvoice
    ? manualInvoiceNo.trim() || editingInvoice.invoiceNo
    : invoiceNoMode === 'manual'
    ? manualInvoiceNo.trim()
    : autoInvoiceNo;

  const editingLinkedVoucherSummary = useMemo(() => {
    if (!editingInvoice) return null;
    return getSaleBillPaymentSummary(editingInvoice, db.vouchers);
  }, [editingInvoice, db.vouchers]);

  const linkedVoucherPaid = editingLinkedVoucherSummary?.voucherPaid ?? 0;

  const handleInvoiceModeSwitch = (mode: 'auto' | 'manual') => {
    if (mode === invoiceNoMode) return;
    if (mode === 'manual') {
      setManualInvoiceNo(autoInvoiceNo);
      setInvoiceNoMode('manual');
    } else {
      const typed = manualInvoiceNo.trim();
      if (typed) {
        setCustomAutoSeed(typed);
      }
      setInvoiceNoMode('auto');
    }
  };

  const handlePaymentStatusChange = (nextStatus: PaymentStatus) => {
    setPaymentStatus(nextStatus);
    if (nextStatus === 'credit') {
      setPaymentMode('Credit');
      setPartialPaidStr('');
    } else if (nextStatus === 'paid') {
      if (paymentMode === 'Credit') setPaymentMode('Cash');
      setPartialPaidStr('');
    } else {
      if (paymentMode === 'Credit') setPaymentMode('Cash');
      if (!partialPaidStr && totals.grandTotal > 0) {
        const remaining = Math.max(0, totals.grandTotal - linkedVoucherPaid);
        setPartialPaidStr(String(Math.round(remaining / 2)));
      }
    }
  };

  const handlePaymentModeChange = (nextMode: PaymentMode) => {
    setPaymentMode(nextMode);
    if (nextMode === 'Credit') {
      setPaymentStatus('credit');
      setPartialPaidStr('');
    } else if (paymentStatus === 'credit') {
      setPaymentStatus('paid');
    }
  };

  const previewBillPaid = useMemo(() => {
    if (billType === 'credit-note') return totals.grandTotal;
    if (paymentStatus === 'paid') {
      return Math.max(0, +(totals.grandTotal - linkedVoucherPaid).toFixed(2));
    }
    if (paymentStatus === 'partial') {
      const entered = Math.max(0, Number(partialPaidStr) || 0);
      return Math.min(Math.max(0, totals.grandTotal - linkedVoucherPaid), +entered.toFixed(2));
    }
    return 0;
  }, [billType, paymentStatus, totals.grandTotal, linkedVoucherPaid, partialPaidStr]);

  const previewTotalPaid = Math.min(
    totals.grandTotal,
    +(previewBillPaid + linkedVoucherPaid).toFixed(2)
  );
  const previewDueAmount = +Math.max(0, totals.grandTotal - previewTotalPaid).toFixed(2);

  const handleSaveBill = (andPrint: boolean) => {
    setFormMessage('');
    if (editingLineId) {
      setFormMessage(
        'Finish updating or cancel the invoice line currently being edited before saving.'
      );
      return;
    }

    const resolvedPartyId = selectedParty?.id ?? editingInvoice?.partyId ?? '';
    const resolvedPartyName = selectedParty?.name ?? editingInvoice?.partyName ?? '';
    if (!resolvedPartyId || !resolvedPartyName) {
      setFormMessage('Please select or add a customer party.');
      return;
    }
    if (lines.length === 0) {
      setFormMessage('Add at least one medicine line item to save the invoice.');
      return;
    }

    const finalInvoiceNo = effectiveInvoiceNo.trim();
    if (!finalInvoiceNo) {
      setFormMessage('Enter a valid Invoice Number or switch to Auto numbering.');
      return;
    }
    const duplicate = db.sales.find(
      (s) =>
        s.id !== editingInvoice?.id &&
        s.invoiceNo.trim().toUpperCase() === finalInvoiceNo.toUpperCase()
    );
    if (duplicate) {
      setFormMessage(
        `Invoice number "${finalInvoiceNo}" already exists. Choose a unique number.`
      );
      return;
    }

    const normalizedLines = lines.map((l) => recalculateSaleLineTax(l, isInterState));
    const subTotal = +normalizedLines
      .reduce((s, l) => s + l.qty * l.rate, 0)
      .toFixed(2);
    const taxableTotal = +normalizedLines
      .reduce((s, l) => s + l.taxableAmount, 0)
      .toFixed(2);
    const totalDiscount = +(subTotal - taxableTotal).toFixed(2);
    const cgstTotal = +normalizedLines
      .reduce((s, l) => s + l.cgstAmount, 0)
      .toFixed(2);
    const sgstTotal = +normalizedLines
      .reduce((s, l) => s + l.sgstAmount, 0)
      .toFixed(2);
    const igstTotal = +normalizedLines
      .reduce((s, l) => s + l.igstAmount, 0)
      .toFixed(2);
    const raw = taxableTotal + cgstTotal + sgstTotal + igstTotal;
    const grandTotal = Math.round(raw);
    const roundOff = +(grandTotal - raw).toFixed(2);
    const totalCost = +normalizedLines
      .reduce((s, l) => s + (l.costTotal ?? 0), 0)
      .toFixed(2);
    const totalProfit = +normalizedLines
      .reduce((s, l) => s + (l.profitAmount ?? 0), 0)
      .toFixed(2);

    let resolvedPaidAmount = 0;
    let resolvedPaymentStatus: PaymentStatus = paymentStatus;
    let resolvedPaymentMode: PaymentMode = paymentMode;

    if (billType === 'credit-note') {
      resolvedPaidAmount = grandTotal;
      resolvedPaymentStatus = 'paid';
    } else if (paymentStatus === 'paid') {
      resolvedPaidAmount = Math.max(0, +(grandTotal - linkedVoucherPaid).toFixed(2));
      resolvedPaymentStatus = 'paid';
      if (resolvedPaymentMode === 'Credit') resolvedPaymentMode = 'Cash';
    } else if (paymentStatus === 'partial') {
      const enteredPartial = +(Number(partialPaidStr) || 0).toFixed(2);
      if (enteredPartial <= 0 && linkedVoucherPaid <= 0) {
        setFormMessage('Enter a partial paid amount greater than ₹0, or switch status to Credit.');
        return;
      }
      const maxDirectPaid = Math.max(0, +(grandTotal - linkedVoucherPaid).toFixed(2));
      resolvedPaidAmount = Math.min(maxDirectPaid, Math.max(0, enteredPartial));
      const combinedPaid = +(resolvedPaidAmount + linkedVoucherPaid).toFixed(2);
      resolvedPaymentStatus = combinedPaid >= grandTotal - 0.01 ? 'paid' : 'partial';
      if (resolvedPaymentMode === 'Credit') resolvedPaymentMode = 'Cash';
    } else {
      resolvedPaidAmount = 0;
      resolvedPaymentStatus = linkedVoucherPaid >= grandTotal - 0.01
        ? 'paid'
        : linkedVoucherPaid > 0
        ? 'partial'
        : 'credit';
      resolvedPaymentMode = 'Credit';
    }

    const now = new Date().toISOString();

    if (editingInvoice) {
      const updatedInvoice: SaleInvoice = {
        ...editingInvoice,
        invoiceNo: finalInvoiceNo,
        date,
        billType,
        paymentMode: resolvedPaymentMode,
        paymentStatus: resolvedPaymentStatus,
        partyId: resolvedPartyId,
        partyName: resolvedPartyName,
        partyGstin: selectedParty?.gstin ?? editingInvoice.partyGstin,
        partyDlNo: selectedParty?.dlNo ?? editingInvoice.partyDlNo,
        partyAddress: selectedParty?.address ?? editingInvoice.partyAddress,
        partyStateCode:
          selectedParty?.stateCode || editingInvoice.partyStateCode || '33',
        partyPhone: selectedParty?.phone ?? editingInvoice.partyPhone,
        partyCustomerCategory:
          selectedParty?.customerCategory ?? editingInvoice.partyCustomerCategory,
        partyDoctorRegNo:
          selectedParty?.customerCategory === 'doctor'
            ? selectedParty.doctorRegNo
            : selectedParty
            ? undefined
            : editingInvoice.partyDoctorRegNo,
        isInterState,
        lines: normalizedLines,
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
        paidAmount: resolvedPaidAmount,
        lrNo: lrNo.trim() || undefined,
        lrDate: lrDate || undefined,
        cases: cases.trim() || undefined,
        transport: transport.trim() || undefined,
        notes: notes.trim(),
        updatedAt: now,
      };

      onUpdateInvoice(updatedInvoice);
      const shouldReturnToInvoices = returnToInvoicesAfterEdit;
      resetSaleForm();
      setReturnToInvoicesAfterEdit(false);
      if (autoDownloadPdf) {
        void downloadSaleInvoicePdf(
          updatedInvoice,
          db.company,
          selectedParty,
          db.items
        );
      }
      if (andPrint) {
        onPrintInvoice(updatedInvoice);
      }
      if (shouldReturnToInvoices && onReturnToInvoices) {
        onReturnToInvoices();
        return;
      }
      setRegisterFeedback(
        `Updated ${updatedInvoice.invoiceNo} (${formatINR(
          updatedInvoice.grandTotal
        )}) and automatically adjusted batch stock.`
      );
      setSubTab('register');
      return;
    }

    const invoice: SaleInvoice = {
      id: generateId('inv'),
      invoiceNo: finalInvoiceNo,
      date,
      billType,
      paymentMode: resolvedPaymentMode,
      paymentStatus: resolvedPaymentStatus,
      partyId: resolvedPartyId,
      partyName: resolvedPartyName,
      partyGstin: selectedParty?.gstin ?? '',
      partyDlNo: selectedParty?.dlNo ?? '',
      partyAddress: selectedParty?.address ?? '',
      partyStateCode: selectedParty?.stateCode || '33',
      partyPhone: selectedParty?.phone,
      partyCustomerCategory: selectedParty?.customerCategory,
      partyDoctorRegNo:
        selectedParty?.customerCategory === 'doctor' ? selectedParty.doctorRegNo : undefined,
      isInterState,
      lines: normalizedLines,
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
      paidAmount: resolvedPaidAmount,
      lrNo: lrNo.trim() || undefined,
      lrDate: lrDate || undefined,
      cases: cases.trim() || undefined,
      transport: transport.trim() || undefined,
      notes: notes.trim(),
      createdAt: now,
      updatedAt: now,
    };

    onSaveInvoice(invoice);
    // Clear seed so Auto automatically continues sequentially from the newly saved invoice in db.sales,
    // and pre-advance manual input if user stays in Manual mode.
    setCustomAutoSeed('');
    if (invoiceNoMode === 'manual') {
      setManualInvoiceNo(incrementFormattedNumber(finalInvoiceNo));
    }
    setLines([]);
    setPartialPaidStr('');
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
            {editingInvoice ? `Editing ${editingInvoice.invoiceNo}` : 'New Sale Bill'}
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
          <div className="flex flex-wrap items-center gap-3">
            {editingInvoice && (
              <button
                type="button"
                onClick={() => handleCancelEditInvoice(false)}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Switch to New Bill</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowProfit((v) => !v)}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              {showProfit ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              <span>{showProfit ? 'Hide Profit' : 'Show Profit'}</span>
            </button>
            <div className="text-xs text-slate-500 font-mono tabular-nums">
              {editingInvoice ? (
                <>
                  Editing: <strong className="text-amber-700">{effectiveInvoiceNo}</strong>
                </>
              ) : (
                <>
                  Bill No ({invoiceNoMode === 'auto' ? 'Auto' : 'Manual'}):{' '}
                  <strong className="text-[#0B2A63]">{effectiveInvoiceNo || '-'}</strong>
                </>
              )}
            </div>
          </div>
        )}
      </div>

      {subTab === 'new' ? (
        <div className="space-y-5">
          {editingInvoice && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950">
              <div>
                <div className="font-bold">
                  Editing Customer Sale Invoice{' '}
                  <span className="font-mono">{editingInvoice.invoiceNo}</span> ·{' '}
                  {editingInvoice.partyName}
                </div>
                <div className="mt-0.5 text-[11px] text-amber-800">
                  Update header fields, add, modify, or remove medicine lines below. Saving automatically adjusts product batch stock.
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleCancelEditInvoice(true)}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-amber-400 bg-white px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100"
              >
                <X className="h-3.5 w-3.5" />
                <span>Cancel Edit</span>
              </button>
            </div>
          )}

          {/* Bill Header */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
            {/* Row 1: Customer, Invoice No (Two-Way Auto/Manual), Date, Bill Type */}
            <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
              <div className="md:col-span-4">
                <label className="mb-1.5 block text-xs font-semibold text-slate-600">
                  Customer / Medical Shop
                </label>
                <select
                  value={selectedParty?.id ?? editingInvoice?.partyId ?? ''}
                  onChange={(e) => handleCustomerChange(e.target.value)}
                  className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-900 focus:border-[#0B2A63] focus:outline-none"
                >
                  {editingInvoice &&
                    !customers.some((c) => c.id === editingInvoice.partyId) && (
                      <option value={editingInvoice.partyId}>
                        {editingInvoice.partyName}{' '}
                        {editingInvoice.partyGstin ? `(${editingInvoice.partyGstin})` : ''}
                      </option>
                    )}
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                      {c.customerCategory === 'doctor' ? ' [Doctor]' : ''}{' '}
                      {c.gstin ? `(${c.gstin})` : c.doctorRegNo ? `(Reg: ${c.doctorRegNo})` : ''}
                    </option>
                  ))}
                </select>
                {selectedParty && (
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-slate-500">
                    {selectedParty.customerCategory === 'doctor' && selectedParty.doctorRegNo && (
                      <>
                        <span>
                          Reg.:{' '}
                          <strong className="font-mono text-teal-800">
                            {selectedParty.doctorRegNo}
                          </strong>
                        </span>
                        <span>·</span>
                      </>
                    )}
                    <span>
                      D.L.: <strong className="font-mono">{selectedParty.dlNo || 'N/A'}</strong>
                    </span>
                    <span>·</span>
                    <span>
                      <strong>{isInterState ? 'IGST' : 'CGST + SGST'}</strong>
                    </span>
                    <span>·</span>
                    <span>
                      Bal:{' '}
                      <strong className="font-mono text-[#0B2A63] tabular-nums">
                        {formatINR(partyBalance)}
                      </strong>
                    </span>
                  </div>
                )}
              </div>

              {/* Two-Way Auto / Manual Invoice Number */}
              <div className="md:col-span-3">
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-slate-600">Invoice No.</label>
                  {!editingInvoice && (
                    <div className="inline-flex rounded-md border border-slate-300 bg-slate-100 p-0.5">
                      <button
                        type="button"
                        onClick={() => handleInvoiceModeSwitch('auto')}
                        className={`rounded px-2 py-0.5 text-[10px] font-bold transition-colors ${
                          invoiceNoMode === 'auto'
                            ? 'bg-[#0B2A63] text-white'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        Auto
                      </button>
                      <button
                        type="button"
                        onClick={() => handleInvoiceModeSwitch('manual')}
                        className={`rounded px-2 py-0.5 text-[10px] font-bold transition-colors ${
                          invoiceNoMode === 'manual'
                            ? 'bg-[#179642] text-white'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        Manual
                      </button>
                    </div>
                  )}
                </div>
                {editingInvoice || invoiceNoMode === 'manual' ? (
                  <input
                    type="text"
                    value={manualInvoiceNo}
                    onChange={(e) => setManualInvoiceNo(e.target.value)}
                    placeholder="e.g. KLC/26-27/101"
                    className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-sm font-semibold text-[#0B2A63] focus:border-[#0B2A63] focus:outline-none"
                  />
                ) : (
                  <input
                    type="text"
                    readOnly
                    value={autoInvoiceNo}
                    className="min-h-[44px] w-full rounded-lg border border-slate-200 bg-slate-50 px-3 font-mono text-sm font-semibold text-[#0B2A63]"
                  />
                )}
                <div className="mt-1 text-[10px] text-slate-500">
                  {editingInvoice
                    ? 'Invoice number can be edited directly.'
                    : invoiceNoMode === 'manual'
                    ? 'Custom start continues sequentially in Auto mode.'
                    : 'Auto-increments from last saved or custom number.'}
                </div>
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
                  onChange={(e) => {
                    const next = e.target.value as BillType;
                    setBillType(next);
                    setCustomAutoSeed('');
                  }}
                  className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#0B2A63] focus:outline-none"
                >
                  <option value="tax-invoice">GST Tax Invoice (B2B)</option>
                  <option value="retail-bill">Retail Bill (B2C)</option>
                  <option value="credit-note">Credit Note / Sales Return</option>
                </select>
              </div>
            </div>

            {/* Row 2: Payment Status (Paid / Credit / Partial), Partial Paid Amount & Payment Mode */}
            {billType !== 'credit-note' && (
              <div className="grid grid-cols-1 gap-4 border-t border-slate-100 pt-3 md:grid-cols-12 md:items-end">
                <div className="md:col-span-4">
                  <label className="mb-1.5 block text-xs font-semibold text-slate-600">
                    Payment Status
                  </label>
                  <div className="inline-flex w-full rounded-lg border border-slate-300 bg-slate-50 p-0.5">
                    {(
                      [
                        { id: 'paid', label: 'Paid', activeClass: 'bg-[#179642] text-white' },
                        { id: 'credit', label: 'Credit', activeClass: 'bg-red-600 text-white' },
                        { id: 'partial', label: 'Partial', activeClass: 'bg-amber-600 text-white' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => handlePaymentStatusChange(opt.id)}
                        className={`min-h-[38px] flex-1 rounded-md text-xs font-semibold transition-colors ${
                          paymentStatus === opt.id
                            ? opt.activeClass
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {paymentStatus === 'partial' && (
                  <div className="md:col-span-3">
                    <label className="mb-1.5 block text-xs font-semibold text-slate-600">
                      Amount Paid Now (₹)
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={partialPaidStr}
                      onChange={(e) => setPartialPaidStr(sanitizeDecimalInput(e.target.value))}
                      placeholder="0.00"
                      className="min-h-[42px] w-full rounded-lg border border-amber-400 bg-amber-50/40 px-3 font-mono text-sm font-bold text-slate-900 focus:border-[#0B2A63] focus:outline-none"
                    />
                  </div>
                )}

                <div className={paymentStatus === 'partial' ? 'md:col-span-2' : 'md:col-span-3'}>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-600">
                    Payment Mode
                  </label>
                  <select
                    value={paymentMode}
                    onChange={(e) => handlePaymentModeChange(e.target.value as PaymentMode)}
                    className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#0B2A63] focus:outline-none"
                  >
                    <option value="Credit">Credit</option>
                    <option value="Cash">Cash</option>
                    <option value="UPI">UPI</option>
                    <option value="Bank / NEFT">Bank / NEFT</option>
                    <option value="Cheque">Cheque</option>
                  </select>
                </div>

                <div className={paymentStatus === 'partial' ? 'md:col-span-3' : 'md:col-span-5'}>
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-mono tabular-nums">
                    <div>
                      <span className="text-slate-500">Paid: </span>
                      <strong className="text-[#179642]">{formatINR(previewTotalPaid)}</strong>
                    </div>
                    <div>
                      <span className="text-slate-500">Due: </span>
                      <strong
                        className={previewDueAmount > 0.01 ? 'text-red-700' : 'text-slate-700'}
                      >
                        {formatINR(previewDueAmount)}
                      </strong>
                    </div>
                    {linkedVoucherPaid > 0 && (
                      <div className="w-full text-[10px] text-[#0B2A63]">
                        Includes {formatINR(linkedVoucherPaid)} from linked receipt voucher(s).
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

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
          <div
            ref={lineFormRef}
            className={`rounded-xl border bg-white p-4 sm:p-5 ${
              editingLineId ? 'border-amber-400 ring-2 ring-amber-200/70' : 'border-slate-200'
            }`}
          >
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-bold text-slate-900">
                  {editingLineId ? 'Edit Medicine & Batch Line' : 'Add Medicine & Batch'}
                </h3>
                {editingLineId && (
                  <span className="rounded bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-900">
                    Editing Line
                  </span>
                )}
              </div>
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

              <div className="flex flex-wrap items-center gap-2">
                {editingLineId && (
                  <button
                    type="button"
                    onClick={handleCancelEditLine}
                    className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                  >
                    <X className="h-4 w-4" />
                    <span>Cancel</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleAddLine}
                  className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg px-5 py-2 text-xs font-semibold text-white whitespace-nowrap ${
                    editingLineId
                      ? 'bg-amber-600 hover:bg-amber-700'
                      : 'bg-[#179642] hover:bg-[#137c36]'
                  }`}
                >
                  {editingLineId ? (
                    <>
                      <Check className="h-4 w-4" />
                      <span>Update Line</span>
                    </>
                  ) : (
                    <>
                      <Plus className="h-4 w-4" />
                      <span>Add Item to Bill</span>
                    </>
                  )}
                </button>
              </div>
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
                      const isEditingThisLine = editingLineId === l.id;
                      return (
                        <tr
                          key={l.id}
                          className={
                            isEditingThisLine ? 'bg-amber-50/70' : 'hover:bg-slate-50'
                          }
                        >
                          <td className="px-2.5 py-2 font-mono tabular-nums">{idx + 1}</td>
                          <td className="px-2.5 py-2 font-mono text-slate-600 tabular-nums">
                            {l.hsn}
                          </td>
                          <td className="px-2.5 py-2">
                            <div className="font-semibold text-slate-900">{l.itemName}</div>
                            <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                              <span>{l.packing}</span>
                              {isEditingThisLine && (
                                <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                                  Editing
                                </span>
                              )}
                            </div>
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
                          <td className="px-2.5 py-2 text-right whitespace-nowrap">
                            <div className="inline-flex items-center justify-end gap-1">
                              <button
                                type="button"
                                onClick={() => handleStartEditLine(l)}
                                className={`rounded p-1.5 transition-colors ${
                                  isEditingThisLine
                                    ? 'bg-amber-100 text-amber-800'
                                    : 'text-slate-500 hover:bg-blue-50 hover:text-[#0B2A63]'
                                }`}
                                title="Edit line"
                                aria-label="Edit line"
                              >
                                <Pencil className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRemoveLine(l.id)}
                                className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                                title="Remove line"
                                aria-label="Remove line"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </div>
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
                  {editingInvoice ? (
                    <button
                      type="button"
                      onClick={() => handleCancelEditInvoice(true)}
                      className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      Cancel Edit
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setLines([])}
                      className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      Clear Lines
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleSaveBill(false)}
                    className="min-h-[44px] rounded-lg border border-[#0B2A63] bg-white px-4 py-2 text-xs font-semibold text-[#0B2A63] hover:bg-slate-50"
                  >
                    {editingInvoice ? 'Update Bill & Adjust Stock' : 'Save Bill'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSaveBill(true)}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#0B2A63] px-5 py-2 text-xs font-semibold text-white hover:bg-[#08204c]"
                  >
                    <Printer className="h-4 w-4" />
                    <span>
                      {editingInvoice
                        ? 'Update & Print A4 / WhatsApp'
                        : 'Save & Print A4 / WhatsApp'}
                    </span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : (
        /* Sales Register */
        <div className="space-y-4">
          {registerFeedback && (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800">
              <span>{registerFeedback}</span>
              <button
                type="button"
                onClick={() => setRegisterFeedback('')}
                className="rounded p-1 text-emerald-700 hover:bg-emerald-100"
                aria-label="Dismiss message"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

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
                      <th className="px-4 py-2.5 font-semibold">Status / Mode</th>
                      <th className="px-4 py-2.5 text-right font-semibold">Grand Total</th>
                      <th className="px-4 py-2.5 text-right font-semibold">Due</th>
                      <th className="px-4 py-2.5 text-right font-semibold">Profit</th>
                      <th className="px-4 py-2.5 text-right font-semibold">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredSales.map((inv) => {
                      const cust = db.parties.find((p) => p.id === inv.partyId);
                      const waUrl = buildWhatsAppShareUrl(inv, db.company, cust?.phone || inv.partyPhone);
                      const paySum = getSaleBillPaymentSummary(inv, db.vouchers);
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
                                    ? 'Partial'
                                    : 'Credit Due'}
                                </span>
                                <span className="text-[11px] text-slate-500">{inv.paymentMode}</span>
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono font-bold text-slate-900 tabular-nums">
                            {formatINR(inv.grandTotal)}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono font-semibold tabular-nums">
                            {paySum.dueAmount > 0.01 ? (
                              <span className="text-red-700">{formatINR(paySum.dueAmount)}</span>
                            ) : (
                              <span className="text-emerald-700">₹0.00</span>
                            )}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono font-semibold text-[#179642] tabular-nums">
                            {inv.totalProfit !== undefined ? formatINR(inv.totalProfit) : '-'}
                          </td>
                          <td className="px-4 py-2.5 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleStartEditInvoice(inv, false)}
                                className="inline-flex min-h-[36px] items-center gap-1 rounded-md border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100"
                                title="Edit invoice"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                                <span>Edit</span>
                              </button>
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
          if (pendingDelete) {
            if (editingInvoice?.id === pendingDelete.id) {
              resetSaleForm();
              setReturnToInvoicesAfterEdit(false);
            }
            onDeleteInvoice(pendingDelete.id);
            setRegisterFeedback(
              `Deleted ${pendingDelete.invoiceNo} and restored batch stock.`
            );
          }
          setPendingDelete(null);
        }}
      />
    </div>
  );
};
