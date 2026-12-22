import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Minus, PackageX, Pencil, Plus, Search, Sparkles, Trash2, X } from 'lucide-react';
import {
  COMMON_PACK_SIZES,
  PHARMA_HSN_PRESETS,
  STANDARD_GST_SLABS,
  STANDARD_PTR_MARGINS,
  suggestPharmaHsn,
} from '../data/defaultData';
import {
  ErpDatabase,
  Item,
  PaymentMode,
  PaymentStatus,
  PurchaseBill,
  PurchaseLine,
} from '../types/erp';
import {
  calculateAutoPtr,
  formatDateDisplay,
  formatExpiryDisplay,
  formatINR,
  formatNumber,
  generateId,
  getPurchaseBillPaymentSummary,
  getTodayIso,
  sanitizeDecimalInput,
  sanitizeIntInput,
} from '../utils/formatters';
import { ConfirmModal } from './ConfirmModal';

export interface ReorderDraft {
  itemId: string;
  suggestedQty: number;
  key: number;
}

export interface EditPurchaseDraft {
  purchaseId: string;
  returnToInvoices?: boolean;
  key: number;
}

interface PurchaseEntryViewProps {
  db: ErpDatabase;
  initialReorder?: ReorderDraft | null;
  onConsumeReorder?: () => void;
  initialEditPurchase?: EditPurchaseDraft | null;
  onConsumeEditPurchase?: () => void;
  onReturnToInvoices?: () => void;
  onAddItem: (item: Item) => void;
  onUpdateItem: (item: Item) => void;
  onSavePurchase: (purchase: PurchaseBill) => void;
  onUpdatePurchase: (purchase: PurchaseBill) => void;
  onDeletePurchase: (purchaseId: string) => void;
  onMarkDamaged?: (target: { itemId: string; batchNo?: string }) => void;
}

function recalculateLineTax(line: PurchaseLine, interState: boolean): PurchaseLine {
  const gross = line.qty * line.purchaseRate;
  const taxable = +(gross * (1 - line.discountPct / 100)).toFixed(2);
  const tax = +(taxable * (line.gstRate / 100)).toFixed(2);
  const cgst = interState ? 0 : +(tax / 2).toFixed(2);
  const sgst = interState ? 0 : +(tax / 2).toFixed(2);
  const igst = interState ? tax : 0;
  return {
    ...line,
    taxableAmount: taxable,
    cgstAmount: cgst,
    sgstAmount: sgst,
    igstAmount: igst,
    totalAmount: +(taxable + cgst + sgst + igst).toFixed(2),
  };
}

export const PurchaseEntryView: React.FC<PurchaseEntryViewProps> = ({
  db,
  initialReorder,
  onConsumeReorder,
  initialEditPurchase,
  onConsumeEditPurchase,
  onReturnToInvoices,
  onAddItem,
  onUpdateItem,
  onSavePurchase,
  onUpdatePurchase,
  onDeletePurchase,
  onMarkDamaged,
}) => {
  const [subTab, setSubTab] = useState<'new' | 'register'>('new');
  const suppliers = useMemo(
    () => db.parties.filter((p) => p.type === 'supplier'),
    [db.parties]
  );

  const [editingPurchase, setEditingPurchase] = useState<PurchaseBill | null>(null);
  const [returnToInvoicesAfterEdit, setReturnToInvoicesAfterEdit] = useState(false);
  const [editingLineId, setEditingLineId] = useState<string | null>(null);
  const [partyId, setPartyId] = useState<string>(suppliers[0]?.id ?? '');
  const [supplierBillNo, setSupplierBillNo] = useState('');
  const [date, setDate] = useState(getTodayIso());
  const [paymentMode, setPaymentMode] = useState<PaymentMode>('Credit');
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatus>('credit');
  const [partialPaidStr, setPartialPaidStr] = useState('');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<PurchaseLine[]>([]);

  const lineFormRef = useRef<HTMLDivElement | null>(null);

  // Line Entry State
  const firstItem = db.items[0];
  const [productMode, setProductMode] = useState<'select' | 'manual' | 'edit'>(
    db.items.length === 0 ? 'manual' : 'select'
  );
  const [itemId, setItemId] = useState<string>(firstItem?.id ?? '');
  const [manualName, setManualName] = useState('');
  const [manualCompany, setManualCompany] = useState('');
  const [manualMinStock, setManualMinStock] = useState(50);
  const [saveToMaster, setSaveToMaster] = useState(true);
  const [packSizeMode, setPackSizeMode] = useState<'preset' | 'manual'>('preset');
  const [packing, setPacking] = useState<string>(firstItem?.packing ?? '1*10 Tab');

  const [hsnMode, setHsnMode] = useState<'auto' | 'manual'>('auto');
  const [hsnCode, setHsnCode] = useState<string>(firstItem?.hsn ?? '30049099');
  const [gstRate, setGstRate] = useState<0 | 5 | 12 | 18 | 28>(
    firstItem?.gstRate ?? 12
  );

  const [batchNo, setBatchNo] = useState('');
  const [expiry, setExpiry] = useState('2028-06');
  const [qtyStr, setQtyStr] = useState('50');
  const [freeQtyStr, setFreeQtyStr] = useState('5');
  const [mrpStr, setMrpStr] = useState<string>(
    (firstItem?.batches[0]?.mrp ?? 100).toFixed(2)
  );
  const [ptrMode, setPtrMode] = useState<'auto' | 'manual'>('auto');
  const [ptrMarginPctStr, setPtrMarginPctStr] = useState<string>('20');
  const [ptrExclGst, setPtrExclGst] = useState<boolean>(true);
  const [manualPtrStr, setManualPtrStr] = useState<string>(
    (firstItem?.batches[0]?.ptr ?? 71.43).toFixed(2)
  );
  const [purchaseRateStr, setPurchaseRateStr] = useState<string>(
    (firstItem?.batches[0]?.purchaseRate ?? 64).toFixed(2)
  );
  const [discountPctStr, setDiscountPctStr] = useState<string>('0');
  const [message, setMessage] = useState('');
  const [registerFeedback, setRegisterFeedback] = useState('');

  const [regSearch, setRegSearch] = useState('');
  const [pendingDelete, setPendingDelete] = useState<PurchaseBill | null>(null);
  const [damagedBillModal, setDamagedBillModal] = useState<PurchaseBill | null>(null);

  const qty = Math.max(0, parseInt(qtyStr, 10) || 0);
  const freeQty = Math.max(0, parseInt(freeQtyStr, 10) || 0);
  const mrp = Math.max(0, parseFloat(mrpStr) || 0);
  const ptrMarginPct = Math.max(0, Math.min(80, parseFloat(ptrMarginPctStr) || 0));
  const manualPtr = Math.max(0, parseFloat(manualPtrStr) || 0);
  const purchaseRate = +(Math.max(0, parseFloat(purchaseRateStr) || 0)).toFixed(2);
  const discountPct = Math.max(0, Math.min(100, parseFloat(discountPctStr) || 0));

  const selectedSupplier =
    suppliers.find((s) => s.id === partyId) ??
    (editingPurchase && editingPurchase.partyId === partyId ? undefined : suppliers[0]);

  const isInterState = selectedSupplier
    ? Boolean(selectedSupplier.stateCode) &&
      selectedSupplier.stateCode !== db.company.stateCode
    : editingPurchase?.isInterState ?? false;

  const activeItem = db.items.find((i) => i.id === itemId) ?? db.items[0];

  const effectivePtr =
    ptrMode === 'auto'
      ? calculateAutoPtr(mrp, gstRate, ptrMarginPct, ptrExclGst)
      : +manualPtr.toFixed(2);

  const handleSelectItem = (newId: string) => {
    setItemId(newId);
    setProductMode('select');
    const itm = db.items.find((i) => i.id === newId);
    if (itm) {
      setPacking(itm.packing);
      const isPreset = (COMMON_PACK_SIZES as readonly string[]).includes(itm.packing);
      setPackSizeMode(isPreset ? 'preset' : 'manual');
      setGstRate(itm.gstRate);

      if (hsnMode === 'auto') {
        const suggested = suggestPharmaHsn(itm.name, itm.packing);
        setHsnCode(itm.hsn || suggested.code);
      } else {
        setHsnCode(itm.hsn);
      }

      const refBatch = itm.batches[0];
      if (refBatch) {
        setMrpStr(refBatch.mrp.toFixed(2));
        setManualPtrStr(refBatch.ptr.toFixed(2));
        setPurchaseRateStr(refBatch.purchaseRate.toFixed(2));
      }
    }
  };

  const resetLineInputs = () => {
    setEditingLineId(null);
    setBatchNo('');
    setQtyStr('50');
    setFreeQtyStr('0');
    setDiscountPctStr('0');
  };

  const resetPurchaseForm = () => {
    setEditingPurchase(null);
    setEditingLineId(null);
    setPartyId(suppliers[0]?.id ?? '');
    setSupplierBillNo('');
    setDate(getTodayIso());
    setPaymentMode('Credit');
    setPaymentStatus('credit');
    setPartialPaidStr('');
    setNotes('');
    setLines([]);
    setBatchNo('');
    setQtyStr('50');
    setFreeQtyStr('5');
    setDiscountPctStr('0');
  };

  const handleSupplierChange = (newPartyId: string) => {
    setPartyId(newPartyId);
    const nextSupplier = suppliers.find((s) => s.id === newPartyId);
    const nextInterState = nextSupplier
      ? Boolean(nextSupplier.stateCode) && nextSupplier.stateCode !== db.company.stateCode
      : false;
    setLines((prev) => prev.map((l) => recalculateLineTax(l, nextInterState)));
  };

  useEffect(() => {
    if (!initialReorder) return;
    const target = db.items.find((i) => i.id === initialReorder.itemId);
    if (target) {
      resetPurchaseForm();
      setSubTab('new');
      handleSelectItem(target.id);
      setQtyStr(String(Math.max(1, initialReorder.suggestedQty)));
      setMessage(
        `Reorder ready for ${target.name} (${target.packing}). Enter supplier bill no. & batch details, then click Add Batch.`
      );
    }
    onConsumeReorder?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialReorder?.key]);

  const handleManualNameChange = (value: string) => {
    setManualName(value);
    if (hsnMode === 'auto' && value.trim().length >= 3) {
      const suggested = suggestPharmaHsn(value, packing);
      setHsnCode(suggested.code);
      setGstRate(suggested.defaultGst);
    }
  };

  const handleStartEditSelected = () => {
    if (!activeItem) return;
    setManualName(activeItem.name);
    setManualCompany(activeItem.company);
    setManualMinStock(activeItem.minStock);
    setProductMode('edit');
  };

  const ensureManualItemInMaster = (): Item | null => {
    const cleanName = manualName.trim().toUpperCase();
    if (!cleanName) return null;

    const existing = db.items.find((i) => i.name.trim().toUpperCase() === cleanName);
    if (existing) {
      setItemId(existing.id);
      setProductMode('select');
      return existing;
    }

    const now = new Date().toISOString();
    const newItem: Item = {
      id: generateId('itm'),
      name: cleanName,
      company: manualCompany.trim() || 'Generic',
      packing: packing.trim() || '1*10 Tab',
      hsn: hsnCode.trim().toUpperCase() || '30049099',
      gstRate,
      rackLocation: '',
      minStock: Math.max(0, Number(manualMinStock) || 50),
      batches: [],
      updatedAt: now,
    };

    onAddItem(newItem);
    setItemId(newItem.id);
    return newItem;
  };

  const handleSaveManualToMaster = () => {
    setMessage('');
    if (!manualName.trim()) {
      setMessage('Enter a Medicine Name first.');
      return;
    }

    if (productMode === 'edit' && activeItem) {
      const cleanName = manualName.trim().toUpperCase();
      const updated: Item = {
        ...activeItem,
        name: cleanName,
        company: manualCompany.trim() || activeItem.company,
        packing: packing.trim() || activeItem.packing,
        hsn: hsnCode.trim().toUpperCase() || activeItem.hsn,
        gstRate,
        minStock: Math.max(0, Number(manualMinStock) || 0),
        updatedAt: new Date().toISOString(),
      };
      onUpdateItem(updated);
      setProductMode('select');
      setMessage(`Updated "${updated.name}" in Medicine Master.`);
      return;
    }

    const saved = ensureManualItemInMaster();
    if (saved) {
      setProductMode('select');
      setManualName('');
      setManualCompany('');
      setMessage(
        `Saved "${saved.name}" (${saved.packing}) to Medicine Master! You can now select it anytime from the scroll-down list.`
      );
    }
  };

  const handleAutoDetectHsn = () => {
    const targetName =
      productMode === 'manual' || productMode === 'edit'
        ? manualName.trim() || activeItem?.name || ''
        : activeItem?.name || '';
    if (!targetName) return;
    const suggested = suggestPharmaHsn(targetName, packing);
    setHsnCode(suggested.code);
    setGstRate(suggested.defaultGst);
    setHsnMode('auto');
  };

  const handleSelectHsnPreset = (code: string) => {
    setHsnCode(code);
    const found = PHARMA_HSN_PRESETS.find((p) => p.code === code);
    if (found) {
      setGstRate(found.defaultGst);
    }
  };

  const handleStartEditPurchase = (bill: PurchaseBill, returnToInvoices = false) => {
    const paySum = getPurchaseBillPaymentSummary(bill, db.vouchers);
    const derivedStatus = bill.paymentStatus ?? paySum.status;
    setEditingPurchase(bill);
    setReturnToInvoicesAfterEdit(returnToInvoices);
    setEditingLineId(null);
    setPartyId(bill.partyId);
    setSupplierBillNo(bill.supplierBillNo);
    setDate(bill.date);
    setPaymentMode(bill.paymentMode);
    setPaymentStatus(derivedStatus);
    setPartialPaidStr(derivedStatus === 'partial' ? String(bill.paidAmount || '') : '');
    setNotes(bill.notes);
    setLines(bill.lines.map((l) => ({ ...l })));
    setBatchNo('');
    setQtyStr('50');
    setFreeQtyStr('0');
    setDiscountPctStr('0');
    setMessage('');
    setRegisterFeedback('');
    setSubTab('new');
  };

  useEffect(() => {
    if (!initialEditPurchase) return;
    const target = db.purchases.find((p) => p.id === initialEditPurchase.purchaseId);
    if (target) {
      handleStartEditPurchase(target, Boolean(initialEditPurchase.returnToInvoices));
    }
    onConsumeEditPurchase?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialEditPurchase?.key]);

  const handleCancelEditPurchase = (returnToRegister = true) => {
    const shouldReturnToInvoices = returnToRegister && returnToInvoicesAfterEdit;
    resetPurchaseForm();
    setReturnToInvoicesAfterEdit(false);
    setMessage('');
    if (shouldReturnToInvoices && onReturnToInvoices) {
      onReturnToInvoices();
      return;
    }
    if (returnToRegister) {
      setSubTab('register');
    }
  };

  const handleStartEditLine = (line: PurchaseLine) => {
    setEditingLineId(line.id);
    setMessage('');

    const existingItem = db.items.find((i) => i.id === line.itemId);
    if (existingItem) {
      setItemId(existingItem.id);
      setProductMode('select');
    } else {
      setManualName(line.itemName);
      setManualCompany('');
      setManualMinStock(50);
      setSaveToMaster(true);
      setProductMode('manual');
    }

    setPacking(line.packing);
    setPackSizeMode(
      (COMMON_PACK_SIZES as readonly string[]).includes(line.packing)
        ? 'preset'
        : 'manual'
    );
    setHsnCode(line.hsn);
    setHsnMode(
      PHARMA_HSN_PRESETS.some((p) => p.code === line.hsn) ? 'auto' : 'manual'
    );
    const validGst = (STANDARD_GST_SLABS as readonly number[]).includes(line.gstRate)
      ? (line.gstRate as 0 | 5 | 12 | 18 | 28)
      : 12;
    setGstRate(validGst);

    setBatchNo(line.batchNo);
    setExpiry(line.expiry);
    setQtyStr(String(line.qty));
    setFreeQtyStr(String(line.freeQty));
    setMrpStr(line.mrp.toFixed(2));
    setPtrMode('manual');
    setManualPtrStr(line.ptr.toFixed(2));
    setPurchaseRateStr(line.purchaseRate.toFixed(2));
    setDiscountPctStr(String(line.discountPct));

    lineFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };

  const handleCancelEditLine = () => {
    resetLineInputs();
    setMessage('');
  };

  const handleRemoveLine = (lineId: string) => {
    setLines((prev) => prev.filter((x) => x.id !== lineId));
    if (editingLineId === lineId) {
      resetLineInputs();
    }
  };

  const handleAddOrUpdateLine = () => {
    setMessage('');
    const wasManualMode = productMode === 'manual';
    let targetItem = activeItem;

    if (productMode === 'manual') {
      if (!manualName.trim()) {
        setMessage('Enter the Medicine Name manually or switch to Select List.');
        return;
      }
      if (!saveToMaster) {
        setMessage('Enable "Add medicine to Master" so inward batch stock can be tracked in inventory.');
        return;
      }
      const createdOrExisting = ensureManualItemInMaster();
      if (!createdOrExisting) {
        setMessage('Enter a valid Medicine Name.');
        return;
      }
      targetItem = createdOrExisting;
      setProductMode('select');
      setManualName('');
      setManualCompany('');
    } else if (productMode === 'edit' && activeItem) {
      const cleanName = manualName.trim().toUpperCase() || activeItem.name;
      const updated: Item = {
        ...activeItem,
        name: cleanName,
        company: manualCompany.trim() || activeItem.company,
        packing: packing.trim() || activeItem.packing,
        hsn: hsnCode.trim().toUpperCase() || activeItem.hsn,
        gstRate,
        minStock: Math.max(0, Number(manualMinStock) || 0),
        updatedAt: new Date().toISOString(),
      };
      onUpdateItem(updated);
      targetItem = updated;
      setProductMode('select');
    }

    if (!targetItem) {
      setMessage('Enter a medicine name manually or select one from the list.');
      return;
    }
    if (!batchNo.trim()) {
      setMessage('Enter a Batch Number for inward stock.');
      return;
    }
    if (!hsnCode.trim()) {
      setMessage('Enter or select an HSN Code.');
      return;
    }
    if (qty <= 0) {
      setMessage('Purchase quantity must be greater than zero.');
      return;
    }

    const cleanBatchNo = batchNo.trim().toUpperCase();
    const builtLine = recalculateLineTax(
      {
        id: editingLineId ?? generateId('pln'),
        itemId: targetItem.id,
        itemName: targetItem.name,
        packing: packing.trim() || targetItem.packing,
        hsn: hsnCode.trim().toUpperCase(),
        batchNo: cleanBatchNo,
        expiry,
        qty,
        freeQty: Math.max(0, freeQty),
        purchaseRate,
        ptr: effectivePtr,
        mrp,
        discountPct,
        gstRate,
        taxableAmount: 0,
        cgstAmount: 0,
        sgstAmount: 0,
        igstAmount: 0,
        totalAmount: 0,
      },
      isInterState
    );

    if (editingLineId) {
      setLines((prev) =>
        prev.map((l) => (l.id === editingLineId ? builtLine : l))
      );
      resetLineInputs();
      setMessage(`Updated batch line ${builtLine.itemName} (${builtLine.batchNo}).`);
      return;
    }

    setLines((prev) => [...prev, builtLine]);
    resetLineInputs();
    if (wasManualMode) {
      setMessage(
        `Added ${targetItem.name} to Medicine Master and to this purchase bill!`
      );
    }
  };

  const totals = useMemo(() => {
    const taxableTotal = +lines.reduce((s, l) => s + l.taxableAmount, 0).toFixed(2);
    const cgstTotal = +lines.reduce((s, l) => s + l.cgstAmount, 0).toFixed(2);
    const sgstTotal = +lines.reduce((s, l) => s + l.sgstAmount, 0).toFixed(2);
    const igstTotal = +lines.reduce((s, l) => s + l.igstAmount, 0).toFixed(2);
    const raw = taxableTotal + cgstTotal + sgstTotal + igstTotal;
    const grandTotal = Math.round(raw);
    const roundOff = +(grandTotal - raw).toFixed(2);
    return { taxableTotal, cgstTotal, sgstTotal, igstTotal, roundOff, grandTotal };
  }, [lines]);

  const editingLinkedPayments = useMemo(() => {
    if (!editingPurchase) return 0;
    return getPurchaseBillPaymentSummary(editingPurchase, db.vouchers).voucherPaid;
  }, [editingPurchase, db.vouchers]);

  const handlePurchasePaymentStatusChange = (nextStatus: PaymentStatus) => {
    setPaymentStatus(nextStatus);
    if (nextStatus === 'credit') {
      setPaymentMode('Credit');
      setPartialPaidStr('');
    } else if (nextStatus === 'paid') {
      if (paymentMode === 'Credit') setPaymentMode('Bank / NEFT');
      setPartialPaidStr('');
    } else {
      if (paymentMode === 'Credit') setPaymentMode('Bank / NEFT');
      if (!partialPaidStr && totals.grandTotal > 0) {
        const remaining = Math.max(0, totals.grandTotal - editingLinkedPayments);
        setPartialPaidStr(String(Math.round(remaining / 2)));
      }
    }
  };

  const handlePurchasePaymentModeChange = (nextMode: PaymentMode) => {
    setPaymentMode(nextMode);
    if (nextMode === 'Credit') {
      setPaymentStatus('credit');
      setPartialPaidStr('');
    } else if (paymentStatus === 'credit') {
      setPaymentStatus('paid');
    }
  };

  const previewBillPaid = useMemo(() => {
    if (paymentStatus === 'paid') {
      return Math.max(0, +(totals.grandTotal - editingLinkedPayments).toFixed(2));
    }
    if (paymentStatus === 'partial') {
      const entered = Math.max(0, Number(partialPaidStr) || 0);
      return Math.min(Math.max(0, totals.grandTotal - editingLinkedPayments), +entered.toFixed(2));
    }
    return 0;
  }, [paymentStatus, totals.grandTotal, editingLinkedPayments, partialPaidStr]);

  const previewTotalPaid = Math.min(
    totals.grandTotal,
    +(previewBillPaid + editingLinkedPayments).toFixed(2)
  );
  const previewDueAmount = +Math.max(0, totals.grandTotal - previewTotalPaid).toFixed(2);

  const handleSavePurchase = () => {
    setMessage('');
    if (editingLineId) {
      setMessage(
        'Finish updating or cancel the batch line currently being edited before saving the purchase bill.'
      );
      return;
    }

    const resolvedPartyId = selectedSupplier?.id ?? editingPurchase?.partyId ?? '';
    const resolvedPartyName = selectedSupplier?.name ?? editingPurchase?.partyName ?? '';
    const resolvedPartyGstin = selectedSupplier?.gstin ?? editingPurchase?.partyGstin ?? '';

    if (!resolvedPartyId || !resolvedPartyName) {
      setMessage('Select a supplier first.');
      return;
    }
    if (!supplierBillNo.trim()) {
      setMessage('Enter the Supplier Bill / Invoice Number.');
      return;
    }
    if (lines.length === 0) {
      setMessage('Add at least one medicine batch to record the purchase.');
      return;
    }

    const normalizedLines = lines.map((l) => recalculateLineTax(l, isInterState));
    const taxableTotal = +normalizedLines
      .reduce((s, l) => s + l.taxableAmount, 0)
      .toFixed(2);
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

    let resolvedPaidAmount = 0;
    let resolvedPaymentStatus: PaymentStatus = paymentStatus;
    let resolvedPaymentMode: PaymentMode = paymentMode;

    if (paymentStatus === 'paid') {
      resolvedPaidAmount = Math.max(0, +(grandTotal - editingLinkedPayments).toFixed(2));
      resolvedPaymentStatus = 'paid';
      if (resolvedPaymentMode === 'Credit') resolvedPaymentMode = 'Bank / NEFT';
    } else if (paymentStatus === 'partial') {
      const enteredPartial = +(Number(partialPaidStr) || 0).toFixed(2);
      if (enteredPartial <= 0 && editingLinkedPayments <= 0) {
        setMessage('Enter a partial paid amount greater than ₹0, or switch status to Credit.');
        return;
      }
      const maxDirectPaid = Math.max(0, +(grandTotal - editingLinkedPayments).toFixed(2));
      resolvedPaidAmount = Math.min(maxDirectPaid, Math.max(0, enteredPartial));
      const combined = +(resolvedPaidAmount + editingLinkedPayments).toFixed(2);
      resolvedPaymentStatus = combined >= grandTotal - 0.01 ? 'paid' : 'partial';
      if (resolvedPaymentMode === 'Credit') resolvedPaymentMode = 'Bank / NEFT';
    } else {
      resolvedPaidAmount = 0;
      resolvedPaymentStatus =
        editingLinkedPayments >= grandTotal - 0.01
          ? 'paid'
          : editingLinkedPayments > 0
          ? 'partial'
          : 'credit';
      resolvedPaymentMode = 'Credit';
    }

    const now = new Date().toISOString();

    if (editingPurchase) {
      const updatedBill: PurchaseBill = {
        ...editingPurchase,
        supplierBillNo: supplierBillNo.trim().toUpperCase(),
        date,
        paymentMode: resolvedPaymentMode,
        paymentStatus: resolvedPaymentStatus,
        partyId: resolvedPartyId,
        partyName: resolvedPartyName,
        partyGstin: resolvedPartyGstin,
        isInterState,
        lines: normalizedLines,
        taxableTotal,
        cgstTotal,
        sgstTotal,
        igstTotal,
        roundOff,
        grandTotal,
        paidAmount: resolvedPaidAmount,
        notes: notes.trim(),
        updatedAt: now,
      };
      onUpdatePurchase(updatedBill);
      const shouldReturnToInvoices = returnToInvoicesAfterEdit;
      resetPurchaseForm();
      setReturnToInvoicesAfterEdit(false);
      if (shouldReturnToInvoices && onReturnToInvoices) {
        onReturnToInvoices();
        return;
      }
      setRegisterFeedback(
        `Updated ${updatedBill.entryNo} (${updatedBill.supplierBillNo}) and automatically adjusted product batch stock.`
      );
      setSubTab('register');
      return;
    }

    const maxSeq = db.purchases.reduce((max, p) => {
      const match = p.entryNo.match(/(\d+)$/);
      const num = match ? parseInt(match[1], 10) : 0;
      return Math.max(max, Number.isFinite(num) ? num : 0);
    }, 0);
    const entryNo = `PUR/26-27/${String(maxSeq + 1).padStart(3, '0')}`;

    const bill: PurchaseBill = {
      id: generateId('pur'),
      entryNo,
      supplierBillNo: supplierBillNo.trim().toUpperCase(),
      date,
      paymentMode: resolvedPaymentMode,
      paymentStatus: resolvedPaymentStatus,
      partyId: resolvedPartyId,
      partyName: resolvedPartyName,
      partyGstin: resolvedPartyGstin,
      isInterState,
      lines: normalizedLines,
      taxableTotal,
      cgstTotal,
      sgstTotal,
      igstTotal,
      roundOff,
      grandTotal,
      paidAmount: resolvedPaidAmount,
      notes: notes.trim(),
      createdAt: now,
      updatedAt: now,
    };

    onSavePurchase(bill);
    setLines([]);
    setSupplierBillNo('');
    setPartialPaidStr('');
    setNotes('');
    setMessage(`Recorded ${entryNo} and updated batch stock, pack sizes, HSN & GST%!`);
  };

  const filteredPurchases = useMemo(() => {
    const q = regSearch.trim().toLowerCase();
    if (!q) return db.purchases;
    return db.purchases.filter(
      (p) =>
        p.entryNo.toLowerCase().includes(q) ||
        p.supplierBillNo.toLowerCase().includes(q) ||
        p.partyName.toLowerCase().includes(q)
    );
  }, [db.purchases, regSearch]);

  return (
    <div className="space-y-5">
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
            {editingPurchase ? `Editing ${editingPurchase.entryNo}` : 'New Purchase Entry'}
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
            Purchase Register ({db.purchases.length})
          </button>
        </div>

        {editingPurchase && subTab === 'new' && (
          <button
            type="button"
            onClick={() => handleCancelEditPurchase(false)}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Switch to New Entry</span>
          </button>
        )}
      </div>

      {subTab === 'new' ? (
        <div className="space-y-5">
          {editingPurchase && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950">
              <div>
                <div className="font-bold">
                  Editing Purchase Bill {editingPurchase.entryNo} · Supplier Bill{' '}
                  <span className="font-mono">{editingPurchase.supplierBillNo}</span>
                </div>
                <div className="mt-0.5 text-[11px] text-amber-800">
                  Add, modify, or remove batch lines below. Saving automatically adjusts inventory batch stock for all changes.
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleCancelEditPurchase(true)}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-amber-400 bg-white px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100"
              >
                <X className="h-3.5 w-3.5" />
                <span>Cancel Edit</span>
              </button>
            </div>
          )}

          {/* Purchase Header */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
              <div className="md:col-span-5">
                <label className="mb-1.5 block text-xs font-semibold text-slate-600">
                  Supplier / Pharma Stockist
                </label>
                <select
                  value={selectedSupplier?.id ?? editingPurchase?.partyId ?? ''}
                  onChange={(e) => handleSupplierChange(e.target.value)}
                  className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-900 focus:border-[#0B2A63] focus:outline-none"
                >
                  {editingPurchase &&
                    !suppliers.some((s) => s.id === editingPurchase.partyId) && (
                      <option value={editingPurchase.partyId}>
                        {editingPurchase.partyName}{' '}
                        {editingPurchase.partyGstin ? `(${editingPurchase.partyGstin})` : ''}
                      </option>
                    )}
                  {suppliers.length === 0 ? (
                    <option value="">No suppliers added yet — add in Parties &amp; Ledger</option>
                  ) : (
                    suppliers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} {s.gstin ? `(${s.gstin})` : ''}
                      </option>
                    ))
                  )}
                </select>
              </div>
              <div className="md:col-span-3">
                <label className="mb-1.5 block text-xs font-semibold text-slate-600">
                  Supplier Bill No.
                </label>
                <input
                  type="text"
                  value={supplierBillNo}
                  onChange={(e) => setSupplierBillNo(e.target.value)}
                  placeholder="e.g. INV-88412"
                  className="min-h-[44px] w-full rounded-lg border border-slate-300 px-3 font-mono text-sm text-slate-900 focus:border-[#0B2A63] focus:outline-none"
                />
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
              <div className="md:col-span-2">
                <label className="mb-1.5 block text-xs font-semibold text-slate-600">
                  Payment Mode
                </label>
                <select
                  value={paymentMode}
                  onChange={(e) => handlePurchasePaymentModeChange(e.target.value as PaymentMode)}
                  className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#0B2A63] focus:outline-none"
                >
                  <option value="Credit">Credit</option>
                  <option value="Bank / NEFT">Bank / NEFT</option>
                  <option value="UPI">UPI</option>
                  <option value="Cash">Cash</option>
                  <option value="Cheque">Cheque</option>
                </select>
              </div>
            </div>

            {/* Payment Status Row (Paid / Credit / Partial) */}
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
                      onClick={() => handlePurchasePaymentStatusChange(opt.id)}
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

              <div className={paymentStatus === 'partial' ? 'md:col-span-5' : 'md:col-span-8'}>
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-mono tabular-nums">
                  <div>
                    <span className="text-slate-500">Paid: </span>
                    <strong className="text-[#179642]">{formatINR(previewTotalPaid)}</strong>
                  </div>
                  <div>
                    <span className="text-slate-500">Payable Due: </span>
                    <strong className={previewDueAmount > 0.01 ? 'text-red-700' : 'text-slate-700'}>
                      {formatINR(previewDueAmount)}
                    </strong>
                  </div>
                  {editingLinkedPayments > 0 && (
                    <div className="w-full text-[10px] text-[#0B2A63]">
                      Includes {formatINR(editingLinkedPayments)} from linked payment voucher(s).
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Dedicated Product, Pack Size, GST %, HSN & PTR Margin Area */}
          <div
            ref={lineFormRef}
            className={`rounded-xl border bg-white p-4 sm:p-5 space-y-5 ${
              editingLineId ? 'border-amber-400 ring-2 ring-amber-200/70' : 'border-slate-200'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900">
                {editingLineId
                  ? 'Edit Inward Batch Line'
                  : 'Inward Medicine, Pack Size, HSN, GST & PTR Margin Entry'}
              </h3>
              {editingLineId && (
                <div className="flex items-center gap-2">
                  <span className="rounded bg-amber-100 px-2.5 py-1 text-[11px] font-bold text-amber-900">
                    Editing Batch Line
                  </span>
                  <button
                    type="button"
                    onClick={handleCancelEditLine}
                    className="inline-flex min-h-[32px] items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <X className="h-3.5 w-3.5" />
                    <span>Cancel Line Edit</span>
                  </button>
                </div>
              )}
            </div>

            {/* Product (Select from Master OR Manual Add/Modify) + Batch + Expiry + Qty */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-bold text-slate-800">
                    Medicine Name (Select from Master or Enter Manually)
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Type a new medicine manually to auto-save it into &quot;Add Medicine to Master&quot; for future scroll-down selection
                  </div>
                </div>
                <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
                  <button
                    type="button"
                    onClick={() => setProductMode('select')}
                    className={`min-h-[34px] rounded-md px-3 py-1 text-xs font-semibold ${
                      productMode === 'select'
                        ? 'bg-[#0B2A63] text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Select List ({db.items.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setManualName('');
                      setManualCompany('');
                      setManualMinStock(50);
                      setProductMode('manual');
                    }}
                    className={`min-h-[34px] rounded-md px-3 py-1 text-xs font-semibold ${
                      productMode === 'manual'
                        ? 'bg-[#179642] text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    + Manual Name
                  </button>
                  {activeItem && (
                    <button
                      type="button"
                      onClick={handleStartEditSelected}
                      className={`inline-flex min-h-[34px] items-center gap-1 rounded-md px-3 py-1 text-xs font-semibold ${
                        productMode === 'edit'
                          ? 'bg-amber-600 text-white'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <Pencil className="h-3 w-3" />
                      <span>Modify</span>
                    </button>
                  )}
                </div>
              </div>

              {productMode === 'select' ? (
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={activeItem?.id ?? ''}
                    onChange={(e) => handleSelectItem(e.target.value)}
                    className="min-h-[44px] flex-1 rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-900 focus:border-[#0B2A63] focus:outline-none"
                  >
                    {db.items.length === 0 ? (
                      <option value="">No medicines in Master yet — click + Manual Name</option>
                    ) : (
                      db.items.map((itm) => (
                        <option key={itm.id} value={itm.id}>
                          {itm.name} ({itm.packing}) · {itm.company}
                        </option>
                      ))
                    )}
                  </select>
                </div>
              ) : (
                <div className="space-y-3 rounded-lg border border-slate-200 bg-white p-3">
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-12 md:items-end">
                    <div className="md:col-span-6">
                      <label className="mb-1 block text-xs font-semibold text-slate-600">
                        {productMode === 'edit'
                          ? 'Modify Medicine Name *'
                          : 'Enter Medicine Name Manually *'}
                      </label>
                      <input
                        type="text"
                        value={manualName}
                        onChange={(e) => handleManualNameChange(e.target.value)}
                        placeholder="e.g. MONTELUKAST 10MG TAB"
                        className="min-h-[44px] w-full rounded-lg border border-slate-300 px-3 text-sm font-semibold text-slate-900 uppercase focus:border-[#0B2A63] focus:outline-none"
                      />
                    </div>
                    <div className="md:col-span-4">
                      <label className="mb-1 block text-xs font-semibold text-slate-600">
                        Company / Mfg
                      </label>
                      <input
                        type="text"
                        value={manualCompany}
                        onChange={(e) => setManualCompany(e.target.value)}
                        placeholder="e.g. Cipla / Sun Pharma"
                        className="min-h-[44px] w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900 focus:border-[#0B2A63] focus:outline-none"
                      />
                    </div>
                    <div className="md:col-span-2">
                      <label className="mb-1 block text-xs font-semibold text-slate-600">
                        Min Stock
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={manualMinStock}
                        onChange={(e) => setManualMinStock(Number(e.target.value))}
                        className="min-h-[44px] w-full rounded-lg border border-slate-300 px-3 font-mono text-sm text-slate-900 focus:border-[#0B2A63] focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-2.5">
                    {productMode === 'manual' ? (
                      <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
                        <input
                          type="checkbox"
                          checked={saveToMaster}
                          onChange={(e) => setSaveToMaster(e.target.checked)}
                          className="h-4 w-4 rounded border-slate-300 text-[#179642] focus:ring-[#179642]"
                        />
                        <span>Save into &quot;Add Medicine to Master&quot; for future scroll-down select</span>
                      </label>
                    ) : (
                      <span className="text-xs font-medium text-amber-800">
                        Editing master item: <strong>{activeItem?.name}</strong> (also updates Pack Size, HSN &amp; GST% selected below)
                      </span>
                    )}

                    <button
                      type="button"
                      onClick={handleSaveManualToMaster}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#0B2A63] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#08204c]"
                    >
                      <Check className="h-3.5 w-3.5" />
                      <span>
                        {productMode === 'edit' ? 'Update Medicine Master' : 'Save to Master Now'}
                      </span>
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Batch + Expiry + Qty + Free Qty */}
            <div className="grid grid-cols-2 gap-3 md:grid-cols-12 md:items-end">
              <div className="col-span-2 md:col-span-3">
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Batch No.
                </label>
                <input
                  type="text"
                  value={batchNo}
                  onChange={(e) => setBatchNo(e.target.value)}
                  placeholder="BATCH01"
                  className="min-h-[44px] w-full rounded-lg border border-slate-300 px-3 font-mono text-xs text-slate-900 focus:border-[#0B2A63] focus:outline-none"
                />
              </div>

              <div className="col-span-2 md:col-span-3">
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Expiry (YYYY-MM)
                </label>
                <input
                  type="month"
                  value={expiry}
                  onChange={(e) => setExpiry(e.target.value)}
                  className="min-h-[44px] w-full rounded-lg border border-slate-300 px-2.5 font-mono text-xs text-slate-900 focus:border-[#0B2A63] focus:outline-none"
                />
              </div>

              <div className="md:col-span-3">
                <label className="mb-1 block text-xs font-semibold text-slate-600">Qty</label>
                <div className="flex items-center">
                  <button
                    type="button"
                    onClick={() => setQtyStr(String(Math.max(1, qty - 1)))}
                    className="flex min-h-[44px] w-10 shrink-0 items-center justify-center rounded-l-lg border border-r-0 border-slate-300 bg-slate-50 text-slate-700 hover:bg-slate-100"
                    aria-label="Decrease qty"
                  >
                    <Minus className="h-3.5 w-3.5" />
                  </button>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={qtyStr}
                    onChange={(e) => setQtyStr(sanitizeIntInput(e.target.value))}
                    onBlur={() => {
                      if (!qtyStr) setQtyStr('1');
                    }}
                    className="min-h-[44px] w-full border border-slate-300 px-2 text-center font-mono text-sm tabular-nums focus:border-[#0B2A63] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setQtyStr(String(qty + 1))}
                    className="flex min-h-[44px] w-10 shrink-0 items-center justify-center rounded-r-lg border border-l-0 border-slate-300 bg-slate-50 text-slate-700 hover:bg-slate-100"
                    aria-label="Increase qty"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <div className="md:col-span-3">
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Free Qty
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={freeQtyStr}
                  onChange={(e) => setFreeQtyStr(sanitizeIntInput(e.target.value))}
                  onBlur={() => {
                    if (!freeQtyStr) setFreeQtyStr('0');
                  }}
                  className="min-h-[44px] w-full rounded-lg border border-slate-300 px-3 text-right font-mono text-sm tabular-nums focus:border-[#0B2A63] focus:outline-none"
                />
              </div>
            </div>

            {/* Pack Size + GST % Quick Slabs + Auto/Manual HSN */}
            <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
              {/* Individual Pack Size Area */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 xl:col-span-6">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-bold text-slate-800">
                      Product Pack Size
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Quick select common size or enter manually
                    </div>
                  </div>
                  <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
                    <button
                      type="button"
                      onClick={() => setPackSizeMode('preset')}
                      className={`min-h-[34px] rounded-md px-3 py-1 text-xs font-semibold ${
                        packSizeMode === 'preset'
                          ? 'bg-[#0B2A63] text-white'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Quick Select
                    </button>
                    <button
                      type="button"
                      onClick={() => setPackSizeMode('manual')}
                      className={`min-h-[34px] rounded-md px-3 py-1 text-xs font-semibold ${
                        packSizeMode === 'manual'
                          ? 'bg-[#0B2A63] text-white'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Manual
                    </button>
                  </div>
                </div>

                {packSizeMode === 'preset' ? (
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {COMMON_PACK_SIZES.map((sz) => {
                      const active = packing === sz;
                      return (
                        <button
                          key={sz}
                          type="button"
                          onClick={() => setPacking(sz)}
                          className={`min-h-[38px] rounded-lg border px-2.5 py-1.5 font-mono text-xs font-semibold transition-colors whitespace-nowrap ${
                            active
                              ? 'border-[#0B2A63] bg-[#0B2A63] text-white'
                              : 'border-slate-300 bg-white text-slate-700 hover:border-slate-400'
                          }`}
                        >
                          {sz}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="mt-3">
                    <input
                      type="text"
                      value={packing}
                      onChange={(e) => setPacking(e.target.value)}
                      placeholder="Custom pack size (e.g. 1*20, 250ml, 500gram)"
                      className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-sm text-slate-900 focus:border-[#0B2A63] focus:outline-none"
                    />
                  </div>
                )}
              </div>

              {/* HSN Code (Auto or Manual) + Quick GST % Slabs */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 xl:col-span-6 space-y-4">
                {/* HSN Section */}
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-bold text-slate-800">
                        HSN Code (Automated / Manual)
                      </div>
                      <div className="text-[11px] text-slate-500">
                        Auto-detect by medicine name, pick pharma HSN, or type manually
                      </div>
                    </div>
                    <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
                      <button
                        type="button"
                        onClick={() => setHsnMode('auto')}
                        className={`min-h-[34px] rounded-md px-3 py-1 text-xs font-semibold ${
                          hsnMode === 'auto'
                            ? 'bg-[#179642] text-white'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        Auto HSN
                      </button>
                      <button
                        type="button"
                        onClick={() => setHsnMode('manual')}
                        className={`min-h-[34px] rounded-md px-3 py-1 text-xs font-semibold ${
                          hsnMode === 'manual'
                            ? 'bg-[#0B2A63] text-white'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        Manual HSN
                      </button>
                    </div>
                  </div>

                  {hsnMode === 'auto' ? (
                    <div className="mt-2.5 flex flex-wrap items-center gap-2">
                      <select
                        value={
                          PHARMA_HSN_PRESETS.some((p) => p.code === hsnCode)
                            ? hsnCode
                            : PHARMA_HSN_PRESETS[0].code
                        }
                        onChange={(e) => handleSelectHsnPreset(e.target.value)}
                        className="min-h-[42px] flex-1 rounded-lg border border-slate-300 bg-white px-3 font-mono text-xs text-slate-900 focus:border-[#0B2A63] focus:outline-none"
                      >
                        {PHARMA_HSN_PRESETS.map((p) => (
                          <option key={p.code} value={p.code}>
                            {p.label}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={handleAutoDetectHsn}
                        className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-[#179642] bg-white px-3 py-1.5 text-xs font-semibold text-[#179642] hover:bg-emerald-50 whitespace-nowrap"
                        title="Suggest HSN & GST% from selected product name"
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                        <span>Auto Detect</span>
                      </button>
                    </div>
                  ) : (
                    <div className="mt-2.5">
                      <input
                        type="text"
                        value={hsnCode}
                        onChange={(e) => setHsnCode(e.target.value)}
                        placeholder="Enter 4–8 digit HSN code (e.g. 30049099)"
                        className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-sm text-slate-900 focus:border-[#0B2A63] focus:outline-none"
                      />
                    </div>
                  )}
                </div>

                {/* Quick GST % Slabs */}
                <div className="border-t border-slate-200 pt-3">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-800">
                      GST % Slab (Quick Select)
                    </span>
                    <span className="font-mono text-xs font-semibold text-[#0B2A63]">
                      Selected: {gstRate}%
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {STANDARD_GST_SLABS.map((slab) => {
                      const active = gstRate === slab;
                      return (
                        <button
                          key={slab}
                          type="button"
                          onClick={() => setGstRate(slab)}
                          className={`min-h-[40px] min-w-[60px] rounded-lg border px-3 py-1.5 font-mono text-xs font-bold transition-colors ${
                            active
                              ? 'border-[#0B2A63] bg-[#0B2A63] text-white'
                              : 'border-slate-300 bg-white text-slate-700 hover:border-slate-400'
                          }`}
                        >
                          {slab}%
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>

            {/* Market Standard PTR Margin Calculator (Automated + Manual) */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-bold text-slate-800">
                    Pricing &amp; Market Standard PTR Margin (Using GST {gstRate}%)
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Auto-calculates PTR from MRP using standard pharma retailer margin, or enter PTR manually
                  </div>
                </div>
                <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
                  <button
                    type="button"
                    onClick={() => setPtrMode('auto')}
                    className={`min-h-[34px] rounded-md px-3 py-1 text-xs font-semibold ${
                      ptrMode === 'auto'
                        ? 'bg-[#179642] text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Auto PTR Margin
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setManualPtrStr(effectivePtr.toFixed(2));
                      setPtrMode('manual');
                    }}
                    className={`min-h-[34px] rounded-md px-3 py-1 text-xs font-semibold ${
                      ptrMode === 'manual'
                        ? 'bg-[#0B2A63] text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Manual PTR
                  </button>
                </div>
              </div>

              <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-12 md:items-end">
                <div className="md:col-span-2">
                  <label className="mb-1 block text-xs font-semibold text-slate-600">MRP (₹)</label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={mrpStr}
                    onFocus={(e) => e.currentTarget.select()}
                    onChange={(e) => setMrpStr(sanitizeDecimalInput(e.target.value))}
                    onBlur={() => setMrpStr((parseFloat(mrpStr) || 0).toFixed(2))}
                    className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-right font-mono text-sm font-semibold tabular-nums focus:border-[#0B2A63] focus:outline-none"
                  />
                </div>

                {ptrMode === 'auto' ? (
                  <>
                    <div className="col-span-2 md:col-span-4">
                      <label className="mb-1 block text-xs font-semibold text-slate-600">
                        Retailer Margin % (Standard)
                      </label>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {STANDARD_PTR_MARGINS.map((m) => (
                          <button
                            key={m}
                            type="button"
                            onClick={() => setPtrMarginPctStr(String(m))}
                            className={`min-h-[40px] rounded-lg border px-2.5 font-mono text-xs font-semibold ${
                              ptrMarginPct === m
                                ? 'border-[#179642] bg-[#179642] text-white'
                                : 'border-slate-300 bg-white text-slate-700'
                            }`}
                          >
                            {m}%
                          </button>
                        ))}
                        <input
                          type="text"
                          inputMode="decimal"
                          value={ptrMarginPctStr}
                          onFocus={(e) => e.currentTarget.select()}
                          onChange={(e) => setPtrMarginPctStr(sanitizeDecimalInput(e.target.value))}
                          onBlur={() => {
                            if (!ptrMarginPctStr) setPtrMarginPctStr('0');
                          }}
                          className="min-h-[40px] w-16 rounded-lg border border-slate-300 bg-white px-2 text-right font-mono text-xs tabular-nums"
                          aria-label="Custom margin percentage"
                        />
                      </div>
                    </div>

                    <div className="md:col-span-2">
                      <label className="mb-1 block text-xs font-semibold text-slate-600">
                        Formula Basis
                      </label>
                      <select
                        value={ptrExclGst ? 'excl' : 'flat'}
                        onChange={(e) => setPtrExclGst(e.target.value === 'excl')}
                        className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-800"
                      >
                        <option value="excl">Excl. GST (Std)</option>
                        <option value="flat">Flat on MRP</option>
                      </select>
                    </div>

                    <div className="md:col-span-2">
                      <label className="mb-1 block text-xs font-semibold text-slate-600">
                        Calculated PTR
                      </label>
                      <div className="flex min-h-[44px] items-center justify-end rounded-lg border border-emerald-200 bg-emerald-50 px-3 font-mono text-sm font-bold text-[#179642] tabular-nums">
                        {formatNumber(effectivePtr)}
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="md:col-span-8">
                    <label className="mb-1 block text-xs font-semibold text-slate-600">
                      Manual PTR Rate (₹)
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={manualPtrStr}
                      onFocus={(e) => e.currentTarget.select()}
                      onChange={(e) => setManualPtrStr(sanitizeDecimalInput(e.target.value))}
                      onBlur={() => setManualPtrStr((parseFloat(manualPtrStr) || 0).toFixed(2))}
                      className="min-h-[44px] w-full max-w-xs rounded-lg border border-slate-300 bg-white px-3 text-right font-mono text-sm font-bold text-[#0B2A63] tabular-nums focus:border-[#0B2A63] focus:outline-none"
                    />
                  </div>
                )}

                <div className="md:col-span-2">
                  <label className="mb-1 block text-xs font-semibold text-slate-600">
                    Purchase Rate (₹)
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={purchaseRateStr}
                    onFocus={(e) => e.currentTarget.select()}
                    onChange={(e) => setPurchaseRateStr(sanitizeDecimalInput(e.target.value))}
                    onBlur={() => setPurchaseRateStr((parseFloat(purchaseRateStr) || 0).toFixed(2))}
                    placeholder="0.00"
                    className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-right font-mono text-sm font-semibold tabular-nums focus:border-[#0B2A63] focus:outline-none"
                  />
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3">
                <label className="text-xs font-semibold text-slate-600">Pur. Disc %</label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={discountPctStr}
                  onFocus={(e) => e.currentTarget.select()}
                  onChange={(e) => setDiscountPctStr(sanitizeDecimalInput(e.target.value))}
                  onBlur={() => {
                    if (!discountPctStr) setDiscountPctStr('0');
                  }}
                  className="min-h-[40px] w-20 rounded-lg border border-slate-300 px-2.5 text-right font-mono text-xs tabular-nums"
                />
                <span className="text-xs text-slate-500 font-mono">
                  Pack: <strong className="text-slate-800">{packing}</strong> · HSN:{' '}
                  <strong className="text-slate-800">{hsnCode}</strong> · GST:{' '}
                  <strong className="text-slate-800">{gstRate}%</strong>
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {editingLineId && (
                  <button
                    type="button"
                    onClick={handleCancelEditLine}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <X className="h-4 w-4" />
                    <span>Cancel</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleAddOrUpdateLine}
                  className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-lg px-5 py-2 text-xs font-semibold text-white ${
                    editingLineId
                      ? 'bg-amber-600 hover:bg-amber-700'
                      : 'bg-[#179642] hover:bg-[#137c36]'
                  }`}
                >
                  {editingLineId ? (
                    <>
                      <Check className="h-4 w-4" />
                      <span>Update Batch Line</span>
                    </>
                  ) : (
                    <>
                      <Plus className="h-4 w-4" />
                      <span>Add Batch Line</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {message && (
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-[#0B2A63]">
                {message}
              </div>
            )}
          </div>

          {/* Lines Table */}
          <div className="rounded-xl border border-slate-200 bg-white">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <th className="px-3 py-2.5 font-semibold">Product</th>
                    <th className="px-3 py-2.5 font-semibold">Pack Size</th>
                    <th className="px-3 py-2.5 font-semibold">HSN</th>
                    <th className="px-3 py-2.5 font-semibold">Batch</th>
                    <th className="px-3 py-2.5 font-semibold">Exp</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Qty+Free</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Pur.Rate</th>
                    <th className="px-3 py-2.5 text-right font-semibold">PTR</th>
                    <th className="px-3 py-2.5 text-right font-semibold">MRP</th>
                    <th className="px-3 py-2.5 text-right font-semibold">GST%</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Net Amt</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {lines.length === 0 ? (
                    <tr>
                      <td colSpan={12} className="px-4 py-8 text-center text-slate-500">
                        No inward batches added yet.
                      </td>
                    </tr>
                  ) : (
                    lines.map((l) => {
                      const isEditingThisLine = editingLineId === l.id;
                      return (
                        <tr
                          key={l.id}
                          className={isEditingThisLine ? 'bg-amber-50/70' : undefined}
                        >
                          <td className="px-3 py-2.5 font-semibold text-slate-900">
                            <div>{l.itemName}</div>
                            {isEditingThisLine && (
                              <span className="mt-0.5 inline-block rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                                Editing
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2.5 font-mono text-slate-700">{l.packing}</td>
                          <td className="px-3 py-2.5 font-mono text-slate-700">{l.hsn}</td>
                          <td className="px-3 py-2.5 font-mono">{l.batchNo}</td>
                          <td className="px-3 py-2.5 font-mono">
                            {formatExpiryDisplay(l.expiry)}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                            {l.qty} + {l.freeQty}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                            <div>{formatNumber(l.purchaseRate)}</div>
                            {l.discountPct > 0 && (
                              <div className="text-[10px] text-slate-500">
                                -{l.discountPct}%
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono font-semibold text-[#179642] tabular-nums">
                            {formatNumber(l.ptr)}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                            {formatNumber(l.mrp)}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                            {l.gstRate}%
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono font-bold tabular-nums">
                            {formatNumber(l.totalAmount)}
                          </td>
                          <td className="px-3 py-2.5 text-right whitespace-nowrap">
                            <div className="inline-flex items-center justify-end gap-1">
                              <button
                                type="button"
                                onClick={() => handleStartEditLine(l)}
                                className={`rounded p-2 transition-colors ${
                                  isEditingThisLine
                                    ? 'bg-amber-100 text-amber-800'
                                    : 'text-slate-500 hover:bg-blue-50 hover:text-[#0B2A63]'
                                }`}
                                title="Edit batch line"
                                aria-label={`Edit batch ${l.batchNo}`}
                              >
                                <Pencil className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRemoveLine(l.id)}
                                className="rounded p-2 text-slate-400 hover:bg-red-50 hover:text-red-600"
                                title="Delete batch line"
                                aria-label={`Delete batch ${l.batchNo}`}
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

            <div className="flex flex-col justify-between gap-4 border-t border-slate-200 bg-slate-50/70 p-5 md:flex-row md:items-center">
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Notes (transport / courier details)"
                className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 text-xs md:max-w-sm"
              />
              <div className="flex flex-wrap items-center gap-3">
                <div className="text-right font-mono text-sm font-bold text-[#0B2A63] tabular-nums">
                  Purchase Total: {formatINR(totals.grandTotal)}
                </div>
                {editingPurchase && (
                  <button
                    type="button"
                    onClick={() => handleCancelEditPurchase(true)}
                    className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    Cancel Edit
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleSavePurchase}
                  className="min-h-[44px] rounded-lg bg-[#0B2A63] px-5 py-2 text-xs font-semibold text-white hover:bg-[#08204c]"
                >
                  {editingPurchase
                    ? 'Update Purchase & Adjust Stock'
                    : 'Save Purchase & Update Stock'}
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : (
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
              <h3 className="text-sm font-bold text-slate-900">Purchase Register</h3>
              <div className="relative w-full sm:w-72">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={regSearch}
                  onChange={(e) => setRegSearch(e.target.value)}
                  placeholder="Search entry, supplier bill..."
                  className="min-h-[40px] w-full rounded-lg border border-slate-300 pl-9 pr-3 text-xs"
                />
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <th className="px-4 py-2.5 font-semibold">Entry No</th>
                    <th className="px-4 py-2.5 font-semibold">Supplier Bill</th>
                    <th className="px-4 py-2.5 font-semibold">Date</th>
                    <th className="px-4 py-2.5 font-semibold">Supplier</th>
                    <th className="px-4 py-2.5 font-semibold">Status</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Batches</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Grand Total</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Due</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredPurchases.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="px-4 py-8 text-center text-slate-500">
                        No purchase bills found.
                      </td>
                    </tr>
                  ) : (
                    filteredPurchases.map((p) => {
                      const totalUnits = p.lines.reduce(
                        (sum, l) => sum + l.qty + l.freeQty,
                        0
                      );
                      const paySum = getPurchaseBillPaymentSummary(p, db.vouchers);
                      return (
                        <tr key={p.id} className="hover:bg-slate-50">
                          <td className="px-4 py-2.5 font-mono font-semibold text-[#0B2A63]">
                            {p.entryNo}
                          </td>
                          <td className="px-4 py-2.5 font-mono">{p.supplierBillNo}</td>
                          <td className="px-4 py-2.5 font-mono">
                            {formatDateDisplay(p.date)}
                          </td>
                          <td className="px-4 py-2.5 font-medium text-slate-900">
                            {p.partyName}
                          </td>
                          <td className="px-4 py-2.5">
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
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono text-slate-600 tabular-nums">
                            {p.lines.length} ({totalUnits} u)
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono font-bold tabular-nums">
                            {formatINR(p.grandTotal)}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono font-semibold tabular-nums">
                            {paySum.dueAmount > 0.01 ? (
                              <span className="text-red-700">{formatINR(paySum.dueAmount)}</span>
                            ) : (
                              <span className="text-emerald-700">₹0.00</span>
                            )}
                          </td>
                          <td className="px-4 py-2.5 text-right whitespace-nowrap">
                            <div className="inline-flex items-center justify-end gap-1.5">
                              {onMarkDamaged && p.lines.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (p.lines.length === 1) {
                                      onMarkDamaged({
                                        itemId: p.lines[0].itemId,
                                        batchNo: p.lines[0].batchNo,
                                      });
                                    } else {
                                      setDamagedBillModal(p);
                                    }
                                  }}
                                  className="inline-flex min-h-[34px] items-center gap-1 rounded border border-orange-300 bg-orange-50 px-2.5 py-1.5 text-xs font-semibold text-orange-800 hover:bg-orange-100"
                                  title="Mark product(s) from this purchase bill as damaged"
                                >
                                  <PackageX className="h-3.5 w-3.5" />
                                  <span>Damaged</span>
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => handleStartEditPurchase(p)}
                                className="inline-flex min-h-[34px] items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-[#0B2A63] hover:bg-blue-50"
                                aria-label={`Edit purchase ${p.entryNo}`}
                              >
                                <Pencil className="h-3.5 w-3.5" />
                                <span>Edit</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setPendingDelete(p)}
                                className="rounded border border-red-200 p-2 text-red-600 hover:bg-red-50"
                                aria-label={`Delete purchase ${p.entryNo}`}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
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
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(pendingDelete)}
        title={`Delete Purchase ${pendingDelete?.entryNo ?? ''}?`}
        description="This removes the purchase bill from the supplier ledger and automatically reverses its inward batch stock."
        confirmLabel="Delete Purchase"
        tone="danger"
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => {
          if (pendingDelete) {
            if (editingPurchase?.id === pendingDelete.id) {
              resetPurchaseForm();
            }
            onDeletePurchase(pendingDelete.id);
            setRegisterFeedback(
              `Deleted ${pendingDelete.entryNo} and reversed its inward batch stock.`
            );
          }
          setPendingDelete(null);
        }}
      />

      {damagedBillModal && onMarkDamaged && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4">
          <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-5 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Mark Product Damaged · {damagedBillModal.supplierBillNo}
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  {damagedBillModal.partyName} · Select the bought item &amp; batch to mark as damaged or expired.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDamagedBillModal(null)}
                className="rounded p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-4 max-h-72 space-y-2 overflow-y-auto">
              {damagedBillModal.lines.map((line) => {
                const exists = db.items.some((i) => i.id === line.itemId);
                return (
                  <div
                    key={line.id}
                    className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-bold text-slate-900">{line.itemName}</div>
                      <div className="font-mono text-[11px] text-slate-500">
                        Batch {line.batchNo} · Exp {formatExpiryDisplay(line.expiry)} · Bought{' '}
                        {line.qty} + {line.freeQty}F
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={!exists}
                      onClick={() => {
                        setDamagedBillModal(null);
                        onMarkDamaged({
                          itemId: line.itemId,
                          batchNo: line.batchNo,
                        });
                      }}
                      className="inline-flex min-h-[32px] shrink-0 items-center gap-1 rounded-md border border-orange-300 bg-orange-50 px-2.5 py-1 text-[11px] font-semibold text-orange-800 hover:bg-orange-100 disabled:opacity-40"
                    >
                      <PackageX className="h-3.5 w-3.5" />
                      <span>Mark Damaged</span>
                    </button>
                  </div>
                );
              })}
            </div>
            <div className="mt-4 flex justify-end">
              <button
                type="button"
                onClick={() => setDamagedBillModal(null)}
                className="min-h-[36px] rounded-lg border border-slate-300 px-4 py-1.5 text-xs font-semibold text-slate-700"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
