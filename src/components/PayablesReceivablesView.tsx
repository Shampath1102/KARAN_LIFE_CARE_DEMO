import React, { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  Link2,
  Pencil,
  Plus,
  ReceiptText,
  Search,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import {
  ErpDatabase,
  LedgerVoucher,
  PaymentMode,
  VoucherType,
} from '../types/erp';
import {
  computePartyBalance,
  EffectivePaymentStatus,
  formatDateDisplay,
  formatINR,
  generateId,
  generateNextVoucherNo,
  getPurchaseBillPaymentSummary,
  getSaleBillPaymentSummary,
  getTodayIso,
} from '../utils/formatters';
import { ConfirmModal } from './ConfirmModal';

interface PayablesReceivablesViewProps {
  db: ErpDatabase;
  onAddVoucher: (voucher: LedgerVoucher) => void;
  onUpdateVoucher: (voucher: LedgerVoucher) => void;
  onDeleteVoucher: (voucherId: string) => void;
}

type MainTab = 'receivables' | 'payables' | 'entries';
type StatusFilter = 'pending' | 'all' | 'credit' | 'partial' | 'paid';

function StatusBadge({ status }: { status: EffectivePaymentStatus }) {
  if (status === 'paid') {
    return (
      <span className="inline-flex items-center gap-1 rounded-md bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-800">
        <CheckCircle2 className="h-3 w-3" />
        <span>Paid</span>
      </span>
    );
  }
  if (status === 'partial') {
    return (
      <span className="inline-flex items-center gap-1 rounded-md bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-900">
        <Clock className="h-3 w-3" />
        <span>Partial</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-md bg-red-100 px-2 py-0.5 text-[11px] font-bold text-red-700">
      <Clock className="h-3 w-3" />
      <span>Credit Due</span>
    </span>
  );
}

export const PayablesReceivablesView: React.FC<PayablesReceivablesViewProps> = ({
  db,
  onAddVoucher,
  onUpdateVoucher,
  onDeleteVoucher,
}) => {
  const [activeTab, setActiveTab] = useState<MainTab>('receivables');
  const [selectedPartyId, setSelectedPartyId] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('pending');
  const [search, setSearch] = useState('');
  const [entryTypeFilter, setEntryTypeFilter] = useState<'all' | VoucherType>('all');
  const [feedback, setFeedback] = useState('');

  // Record / Edit Voucher Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingVoucher, setEditingVoucher] = useState<LedgerVoucher | null>(null);
  const [vType, setVType] = useState<VoucherType>('receipt');
  const [vPartyId, setVPartyId] = useState<string>('');
  const [allocationMode, setAllocationMode] = useState<'bill' | 'on-account'>('bill');
  const [vLinkedBillId, setVLinkedBillId] = useState<string>('');
  const [vDate, setVDate] = useState<string>(getTodayIso());
  const [vAmountStr, setVAmountStr] = useState<string>('');
  const [vMode, setVMode] = useState<Exclude<PaymentMode, 'Credit'>>('UPI');
  const [vRef, setVRef] = useState<string>('');
  const [vNotes, setVNotes] = useState<string>('');
  const [modalError, setModalError] = useState<string>('');

  const [pendingDelete, setPendingDelete] = useState<LedgerVoucher | null>(null);

  const customers = useMemo(
    () => db.parties.filter((p) => p.type === 'customer'),
    [db.parties]
  );
  const suppliers = useMemo(
    () => db.parties.filter((p) => p.type === 'supplier'),
    [db.parties]
  );

  // Enriched Customer Sale Bills (exclude credit notes from receivables bill list)
  const saleBillRows = useMemo(() => {
    return db.sales
      .filter((s) => s.billType !== 'credit-note')
      .map((inv) => {
        const summary = getSaleBillPaymentSummary(inv, db.vouchers);
        return { inv, summary };
      })
      .sort(
        (a, b) =>
          b.inv.date.localeCompare(a.inv.date) ||
          b.inv.createdAt.localeCompare(a.inv.createdAt)
      );
  }, [db.sales, db.vouchers]);

  // Enriched Supplier Purchase Bills
  const purchaseBillRows = useMemo(() => {
    return db.purchases
      .map((bill) => {
        const summary = getPurchaseBillPaymentSummary(bill, db.vouchers);
        return { bill, summary };
      })
      .sort(
        (a, b) =>
          b.bill.date.localeCompare(a.bill.date) ||
          b.bill.createdAt.localeCompare(a.bill.createdAt)
      );
  }, [db.purchases, db.vouchers]);

  // KPI Metrics
  const kpis = useMemo(() => {
    const totalReceivables = customers.reduce(
      (sum, c) => sum + Math.max(0, computePartyBalance(c, db.sales, db.purchases, db.vouchers)),
      0
    );
    const totalPayables = suppliers.reduce(
      (sum, s) => sum + Math.max(0, computePartyBalance(s, db.sales, db.purchases, db.vouchers)),
      0
    );
    const pendingSaleBills = saleBillRows.filter((r) => r.summary.dueAmount > 0.01);
    const pendingPurchaseBills = purchaseBillRows.filter((r) => r.summary.dueAmount > 0.01);
    const receiptVouchers = db.vouchers.filter((v) => v.type === 'receipt');
    const paymentVouchers = db.vouchers.filter((v) => v.type === 'payment');

    return {
      totalReceivables,
      totalPayables,
      pendingSaleCount: pendingSaleBills.length,
      pendingSaleDueTotal: pendingSaleBills.reduce((s, r) => s + r.summary.dueAmount, 0),
      pendingPurchaseCount: pendingPurchaseBills.length,
      pendingPurchaseDueTotal: pendingPurchaseBills.reduce((s, r) => s + r.summary.dueAmount, 0),
      receiptVoucherCount: receiptVouchers.length,
      receiptVoucherTotal: receiptVouchers.reduce((s, v) => s + v.amount, 0),
      paymentVoucherCount: paymentVouchers.length,
      paymentVoucherTotal: paymentVouchers.reduce((s, v) => s + v.amount, 0),
    };
  }, [customers, suppliers, db.sales, db.purchases, db.vouchers, saleBillRows, purchaseBillRows]);

  const filteredSaleRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return saleBillRows.filter(({ inv, summary }) => {
      if (selectedPartyId !== 'all' && inv.partyId !== selectedPartyId) return false;
      if (statusFilter === 'pending' && summary.dueAmount <= 0.01) return false;
      if (statusFilter === 'credit' && summary.status !== 'credit') return false;
      if (statusFilter === 'partial' && summary.status !== 'partial') return false;
      if (statusFilter === 'paid' && summary.status !== 'paid') return false;
      if (q) {
        return (
          inv.invoiceNo.toLowerCase().includes(q) ||
          inv.partyName.toLowerCase().includes(q) ||
          inv.paymentMode.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [saleBillRows, selectedPartyId, statusFilter, search]);

  const filteredPurchaseRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return purchaseBillRows.filter(({ bill, summary }) => {
      if (selectedPartyId !== 'all' && bill.partyId !== selectedPartyId) return false;
      if (statusFilter === 'pending' && summary.dueAmount <= 0.01) return false;
      if (statusFilter === 'credit' && summary.status !== 'credit') return false;
      if (statusFilter === 'partial' && summary.status !== 'partial') return false;
      if (statusFilter === 'paid' && summary.status !== 'paid') return false;
      if (q) {
        return (
          bill.entryNo.toLowerCase().includes(q) ||
          bill.supplierBillNo.toLowerCase().includes(q) ||
          bill.partyName.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [purchaseBillRows, selectedPartyId, statusFilter, search]);

  // Party-wise summary cards for Customers or Suppliers
  const customerSummaries = useMemo(() => {
    return customers
      .map((party) => {
        const netBalance = computePartyBalance(party, db.sales, db.purchases, db.vouchers);
        const billsDue = saleBillRows
          .filter((r) => r.inv.partyId === party.id)
          .reduce((s, r) => s + r.summary.dueAmount, 0);
        const onAccountReceipts = db.vouchers
          .filter((v) => v.partyId === party.id && v.type === 'receipt' && !v.linkedBillId)
          .reduce((s, v) => s + v.amount, 0);
        const pendingBillsCount = saleBillRows.filter(
          (r) => r.inv.partyId === party.id && r.summary.dueAmount > 0.01
        ).length;
        return {
          party,
          netBalance,
          billsDue,
          onAccountReceipts,
          pendingBillsCount,
        };
      })
      .sort((a, b) => b.netBalance - a.netBalance);
  }, [customers, db.sales, db.purchases, db.vouchers, saleBillRows]);

  const supplierSummaries = useMemo(() => {
    return suppliers
      .map((party) => {
        const netBalance = computePartyBalance(party, db.sales, db.purchases, db.vouchers);
        const billsDue = purchaseBillRows
          .filter((r) => r.bill.partyId === party.id)
          .reduce((s, r) => s + r.summary.dueAmount, 0);
        const onAccountPayments = db.vouchers
          .filter((v) => v.partyId === party.id && v.type === 'payment' && !v.linkedBillId)
          .reduce((s, v) => s + v.amount, 0);
        const pendingBillsCount = purchaseBillRows.filter(
          (r) => r.bill.partyId === party.id && r.summary.dueAmount > 0.01
        ).length;
        return {
          party,
          netBalance,
          billsDue,
          onAccountPayments,
          pendingBillsCount,
        };
      })
      .sort((a, b) => b.netBalance - a.netBalance);
  }, [suppliers, db.sales, db.purchases, db.vouchers, purchaseBillRows]);

  const filteredVouchers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...db.vouchers]
      .filter((v) => {
        if (activeTab === 'receivables' && v.type !== 'receipt') return false;
        if (activeTab === 'payables' && v.type !== 'payment') return false;
        if (activeTab === 'entries' && entryTypeFilter !== 'all' && v.type !== entryTypeFilter) {
          return false;
        }
        if (selectedPartyId !== 'all' && v.partyId !== selectedPartyId) return false;
        if (q) {
          return (
            v.voucherNo.toLowerCase().includes(q) ||
            v.partyName.toLowerCase().includes(q) ||
            (v.linkedBillNo || '').toLowerCase().includes(q) ||
            v.reference.toLowerCase().includes(q) ||
            v.notes.toLowerCase().includes(q)
          );
        }
        return true;
      })
      .sort(
        (a, b) =>
          b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)
      );
  }, [db.vouchers, activeTab, entryTypeFilter, selectedPartyId, search]);

  // Available bills for the modal's selected party (adjusting out the editing voucher's own amount so due is accurate)
  const modalPartyBills = useMemo(() => {
    if (!vPartyId) return [];
    const vouchersWithoutSelf = editingVoucher
      ? db.vouchers.filter((v) => v.id !== editingVoucher.id)
      : db.vouchers;

    if (vType === 'receipt') {
      return db.sales
        .filter((s) => s.partyId === vPartyId && s.billType !== 'credit-note')
        .map((inv) => {
          const sum = getSaleBillPaymentSummary(inv, vouchersWithoutSelf);
          return {
            id: inv.id,
            billNo: inv.invoiceNo,
            date: inv.date,
            grandTotal: inv.grandTotal,
            dueAmount: sum.dueAmount,
            label: `${inv.invoiceNo} · ${formatDateDisplay(inv.date)} · Total ${formatINR(inv.grandTotal)} · Due ${formatINR(sum.dueAmount)}`,
          };
        })
        .sort((a, b) => b.dueAmount - a.dueAmount || b.date.localeCompare(a.date));
    }

    return db.purchases
      .filter((p) => p.partyId === vPartyId)
      .map((bill) => {
        const sum = getPurchaseBillPaymentSummary(bill, vouchersWithoutSelf);
        return {
          id: bill.id,
          billNo: bill.supplierBillNo,
          date: bill.date,
          grandTotal: bill.grandTotal,
          dueAmount: sum.dueAmount,
          label: `${bill.supplierBillNo} (${bill.entryNo}) · ${formatDateDisplay(bill.date)} · Total ${formatINR(bill.grandTotal)} · Due ${formatINR(sum.dueAmount)}`,
        };
      })
      .sort((a, b) => b.dueAmount - a.dueAmount || b.date.localeCompare(a.date));
  }, [vPartyId, vType, db.sales, db.purchases, db.vouchers, editingVoucher]);

  const selectedModalBill = modalPartyBills.find((b) => b.id === vLinkedBillId);

  const openNewVoucherModal = (opts: {
    type: VoucherType;
    partyId?: string;
    linkedBillId?: string;
    suggestedAmount?: number;
    allocation?: 'bill' | 'on-account';
  }) => {
    const partyList = opts.type === 'receipt' ? customers : suppliers;
    const defaultPartyId = opts.partyId || partyList[0]?.id || '';
    setEditingVoucher(null);
    setVType(opts.type);
    setVPartyId(defaultPartyId);
    setAllocationMode(opts.allocation ?? (opts.linkedBillId ? 'bill' : 'on-account'));
    setVLinkedBillId(opts.linkedBillId ?? '');
    setVDate(getTodayIso());
    setVAmountStr(
      opts.suggestedAmount && opts.suggestedAmount > 0
        ? String(+opts.suggestedAmount.toFixed(2))
        : ''
    );
    setVMode('UPI');
    setVRef('');
    setVNotes('');
    setModalError('');
    setModalOpen(true);
  };

  const openEditVoucherModal = (voucher: LedgerVoucher) => {
    setEditingVoucher(voucher);
    setVType(voucher.type);
    setVPartyId(voucher.partyId);
    setAllocationMode(voucher.linkedBillId ? 'bill' : 'on-account');
    setVLinkedBillId(voucher.linkedBillId ?? '');
    setVDate(voucher.date);
    setVAmountStr(String(voucher.amount));
    setVMode(voucher.mode);
    setVRef(voucher.reference || '');
    setVNotes(voucher.notes || '');
    setModalError('');
    setModalOpen(true);
  };

  const handleModalPartyChange = (nextPartyId: string) => {
    setVPartyId(nextPartyId);
    setVLinkedBillId('');
  };

  const handleSaveVoucher = (e: React.FormEvent) => {
    e.preventDefault();
    setModalError('');
    const amount = Number(vAmountStr);
    if (!vPartyId) {
      setModalError('Please select a party.');
      return;
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      setModalError('Enter a valid amount greater than zero.');
      return;
    }
    if (allocationMode === 'bill' && !vLinkedBillId) {
      setModalError('Select a bill to link this entry to, or switch to On Account.');
      return;
    }

    const party = db.parties.find((p) => p.id === vPartyId);
    const partyName = party?.name ?? editingVoucher?.partyName ?? '';
    const linkedBill =
      allocationMode === 'bill'
        ? modalPartyBills.find((b) => b.id === vLinkedBillId)
        : undefined;
    const now = new Date().toISOString();

    if (editingVoucher) {
      const updated: LedgerVoucher = {
        ...editingVoucher,
        date: vDate,
        partyId: vPartyId,
        partyName,
        amount: +amount.toFixed(2),
        mode: vMode,
        reference: vRef.trim(),
        notes: vNotes.trim(),
        linkedBillId: linkedBill?.id,
        linkedBillNo: linkedBill?.billNo,
        linkedBillKind: linkedBill
          ? vType === 'receipt'
            ? 'sale'
            : 'purchase'
          : undefined,
        updatedAt: now,
      };
      onUpdateVoucher(updated);
      setFeedback(
        `Updated ${updated.voucherNo} (${formatINR(updated.amount)})${
          updated.linkedBillNo ? ` linked to ${updated.linkedBillNo}` : ' (On Account)'
        } and synced all ledgers.`
      );
      setModalOpen(false);
      return;
    }

    const voucherNo = generateNextVoucherNo(db.vouchers, vType);
    const created: LedgerVoucher = {
      id: generateId('vch'),
      voucherNo,
      date: vDate,
      type: vType,
      partyId: vPartyId,
      partyName,
      amount: +amount.toFixed(2),
      mode: vMode,
      reference: vRef.trim(),
      notes: vNotes.trim(),
      linkedBillId: linkedBill?.id,
      linkedBillNo: linkedBill?.billNo,
      linkedBillKind: linkedBill
        ? vType === 'receipt'
          ? 'sale'
          : 'purchase'
        : undefined,
      createdAt: now,
      updatedAt: now,
    };
    onAddVoucher(created);
    setFeedback(
      `Recorded ${created.voucherNo} · ${formatINR(created.amount)} for ${created.partyName}${
        created.linkedBillNo ? ` against ${created.linkedBillNo}` : ' (On Account)'
      }.`
    );
    setModalOpen(false);
  };

  const modalPartyList = vType === 'receipt' ? customers : suppliers;

  return (
    <div className="space-y-5">
      {/* KPI Summary Strip */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Customer Receivables (Due)</span>
            <ArrowDownLeft className="h-4 w-4 text-[#179642]" />
          </div>
          <div className="mt-1.5 font-mono text-2xl font-bold text-[#179642] tabular-nums">
            {formatINR(kpis.totalReceivables)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            {kpis.pendingSaleCount} pending sale bill{kpis.pendingSaleCount === 1 ? '' : 's'} ·{' '}
            <span className="font-mono font-semibold text-slate-700">
              {formatINR(kpis.pendingSaleDueTotal)}
            </span>{' '}
            bill due
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Supplier Payables (Due)</span>
            <ArrowUpRight className="h-4 w-4 text-[#0B2A63]" />
          </div>
          <div className="mt-1.5 font-mono text-2xl font-bold text-[#0B2A63] tabular-nums">
            {formatINR(kpis.totalPayables)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            {kpis.pendingPurchaseCount} pending purchase bill
            {kpis.pendingPurchaseCount === 1 ? '' : 's'} ·{' '}
            <span className="font-mono font-semibold text-slate-700">
              {formatINR(kpis.pendingPurchaseDueTotal)}
            </span>{' '}
            bill due
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Customer Receipts Logged</span>
            <ReceiptText className="h-4 w-4 text-emerald-600" />
          </div>
          <div className="mt-1.5 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {formatINR(kpis.receiptVoucherTotal)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            {kpis.receiptVoucherCount} receipt entr{kpis.receiptVoucherCount === 1 ? 'y' : 'ies'} synced
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Supplier Payments Logged</span>
            <Wallet className="h-4 w-4 text-indigo-600" />
          </div>
          <div className="mt-1.5 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {formatINR(kpis.paymentVoucherTotal)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            {kpis.paymentVoucherCount} payment entr{kpis.paymentVoucherCount === 1 ? 'y' : 'ies'} synced
          </div>
        </div>
      </section>

      {feedback && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800">
          <span>{feedback}</span>
          <button
            type="button"
            onClick={() => setFeedback('')}
            className="rounded p-1 text-emerald-700 hover:bg-emerald-100"
            aria-label="Dismiss message"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Main Switcher & Quick Record Buttons */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap rounded-lg border border-slate-200 bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => {
              setActiveTab('receivables');
              setSelectedPartyId('all');
            }}
            className={`min-h-[40px] rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              activeTab === 'receivables'
                ? 'bg-white text-[#0B2A63] shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Customer Receivables ({kpis.pendingSaleCount} Due)
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('payables');
              setSelectedPartyId('all');
            }}
            className={`min-h-[40px] rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              activeTab === 'payables'
                ? 'bg-white text-[#0B2A63] shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Supplier Payables ({kpis.pendingPurchaseCount} Due)
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('entries');
              setSelectedPartyId('all');
            }}
            className={`min-h-[40px] rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              activeTab === 'entries'
                ? 'bg-white text-[#0B2A63] shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Payment &amp; Receipt Entries ({db.vouchers.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() =>
              openNewVoucherModal({
                type: 'receipt',
                partyId:
                  activeTab === 'receivables' && selectedPartyId !== 'all'
                    ? selectedPartyId
                    : undefined,
                allocation: 'bill',
              })
            }
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#179642] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#137c36] whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            <span>Record Receipt</span>
          </button>
          <button
            type="button"
            onClick={() =>
              openNewVoucherModal({
                type: 'payment',
                partyId:
                  activeTab === 'payables' && selectedPartyId !== 'all'
                    ? selectedPartyId
                    : undefined,
                allocation: 'bill',
              })
            }
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#0B2A63] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#08204c] whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            <span>Record Payment</span>
          </button>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-12 md:items-end">
          <div className="md:col-span-4">
            <label className="mb-1 block text-xs font-semibold text-slate-600">
              {activeTab === 'receivables'
                ? 'Filter by Customer'
                : activeTab === 'payables'
                ? 'Filter by Supplier'
                : 'Filter by Party'}
            </label>
            <select
              value={selectedPartyId}
              onChange={(e) => setSelectedPartyId(e.target.value)}
              className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-900"
            >
              <option value="all">
                All{' '}
                {activeTab === 'receivables'
                  ? `Customers (${customers.length})`
                  : activeTab === 'payables'
                  ? `Suppliers (${suppliers.length})`
                  : `Parties (${db.parties.length})`}
              </option>
              {(activeTab === 'receivables'
                ? customers
                : activeTab === 'payables'
                ? suppliers
                : db.parties
              ).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>

          {activeTab !== 'entries' ? (
            <div className="md:col-span-4">
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                Bill Payment Status
              </label>
              <div className="inline-flex w-full rounded-lg border border-slate-300 bg-slate-50 p-0.5">
                {(
                  [
                    { id: 'pending', label: 'Pending' },
                    { id: 'credit', label: 'Credit' },
                    { id: 'partial', label: 'Partial' },
                    { id: 'paid', label: 'Paid' },
                    { id: 'all', label: 'All' },
                  ] as const
                ).map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setStatusFilter(s.id)}
                    className={`min-h-[34px] flex-1 rounded-md px-2 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                      statusFilter === s.id
                        ? 'bg-[#0B2A63] text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="md:col-span-4">
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                Entry Type
              </label>
              <div className="inline-flex w-full rounded-lg border border-slate-300 bg-slate-50 p-0.5">
                {(
                  [
                    { id: 'all', label: 'All Entries' },
                    { id: 'receipt', label: 'Customer Receipts' },
                    { id: 'payment', label: 'Supplier Payments' },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setEntryTypeFilter(t.id)}
                    className={`min-h-[34px] flex-1 rounded-md px-2 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                      entryTypeFilter === t.id
                        ? 'bg-[#0B2A63] text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="md:col-span-4">
            <label className="mb-1 block text-xs font-semibold text-slate-600">Search</label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Bill no, party, voucher no, UTR..."
                className="min-h-[40px] w-full rounded-lg border border-slate-300 pl-9 pr-3 text-xs"
              />
            </div>
          </div>
        </div>
      </div>

      {/* TAB 1: CUSTOMER RECEIVABLES */}
      {activeTab === 'receivables' && (
        <div className="space-y-5">
          {/* Customer Bills Table */}
          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3.5">
              <h3 className="text-sm font-bold text-slate-900">
                Customer Sale Invoices — Bill-wise Receivables ({filteredSaleRows.length})
              </h3>
              <span className="font-mono text-xs font-bold text-[#179642] tabular-nums">
                Filtered Due:{' '}
                {formatINR(filteredSaleRows.reduce((s, r) => s + r.summary.dueAmount, 0))}
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <th className="px-4 py-2.5 font-semibold">Invoice No</th>
                    <th className="px-4 py-2.5 font-semibold">Date</th>
                    <th className="px-4 py-2.5 font-semibold">Customer</th>
                    <th className="px-4 py-2.5 font-semibold">Status</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Bill Total</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Paid</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Due Balance</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredSaleRows.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-4 py-8 text-center text-slate-500">
                        No customer invoices match the selected filters.
                      </td>
                    </tr>
                  ) : (
                    filteredSaleRows.map(({ inv, summary }) => (
                      <tr key={inv.id} className="hover:bg-slate-50">
                        <td className="px-4 py-2.5 font-mono font-bold text-[#0B2A63]">
                          {inv.invoiceNo}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-slate-600 tabular-nums">
                          {formatDateDisplay(inv.date)}
                        </td>
                        <td className="px-4 py-2.5 font-medium text-slate-900">
                          {inv.partyName}
                        </td>
                        <td className="px-4 py-2.5">
                          <StatusBadge status={summary.status} />
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono font-semibold text-slate-900 tabular-nums">
                          {formatINR(inv.grandTotal)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                          <div className="font-semibold text-[#179642]">
                            {formatINR(summary.totalPaid)}
                          </div>
                          {summary.voucherPaid > 0 && (
                            <div className="text-[10px] text-slate-500">
                              {summary.linkedVouchers.length} receipt
                              {summary.linkedVouchers.length === 1 ? '' : 's'}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono font-bold tabular-nums">
                          <span
                            className={
                              summary.dueAmount > 0.01 ? 'text-red-700' : 'text-slate-400'
                            }
                          >
                            {formatINR(summary.dueAmount)}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-right whitespace-nowrap">
                          {summary.dueAmount > 0.01 ? (
                            <button
                              type="button"
                              onClick={() =>
                                openNewVoucherModal({
                                  type: 'receipt',
                                  partyId: inv.partyId,
                                  linkedBillId: inv.id,
                                  suggestedAmount: summary.dueAmount,
                                  allocation: 'bill',
                                })
                              }
                              className="inline-flex min-h-[34px] items-center gap-1 rounded-md bg-[#179642] px-3 py-1 text-[11px] font-semibold text-white hover:bg-[#137c36]"
                            >
                              <Link2 className="h-3.5 w-3.5" />
                              <span>Receive</span>
                            </button>
                          ) : (
                            <span className="text-[11px] font-medium text-emerald-700">
                              Settled
                            </span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Customer Account Balances (Opening + Bill Due + On-Account) */}
          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="border-b border-slate-200 px-5 py-3.5">
              <h3 className="text-sm font-bold text-slate-900">
                Customer Accounts Summary (Opening Balance, Bill Dues &amp; On-Account Receipts)
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <th className="px-4 py-2.5 font-semibold">Customer</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Opening Bal</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Pending Bills</th>
                    <th className="px-4 py-2.5 text-right font-semibold">On-Account Rcpts</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Net Receivable</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {customerSummaries.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-6 text-center text-slate-500">
                        No customer accounts found.
                      </td>
                    </tr>
                  ) : (
                    customerSummaries.map((c) => (
                      <tr key={c.party.id} className="hover:bg-slate-50">
                        <td className="px-4 py-2.5">
                          <div className="font-semibold text-slate-900">{c.party.name}</div>
                          <div className="font-mono text-[11px] text-slate-500">
                            {c.party.phone || c.party.gstin || 'Customer'}
                          </div>
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-600">
                          {formatINR(c.party.openingBalance)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                          {formatINR(c.billsDue)}{' '}
                          <span className="text-[11px] text-slate-500">
                            ({c.pendingBillsCount})
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#179642]">
                          {formatINR(c.onAccountReceipts)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono font-bold tabular-nums text-[#179642]">
                          {formatINR(c.netBalance)}
                        </td>
                        <td className="px-4 py-2.5 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() =>
                              openNewVoucherModal({
                                type: 'receipt',
                                partyId: c.party.id,
                                suggestedAmount: c.netBalance > 0 ? c.netBalance : undefined,
                                allocation: 'on-account',
                              })
                            }
                            className="inline-flex min-h-[32px] items-center gap-1 rounded border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100"
                          >
                            <Plus className="h-3 w-3" />
                            <span>On-Account Receipt</span>
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: SUPPLIER PAYABLES */}
      {activeTab === 'payables' && (
        <div className="space-y-5">
          {/* Supplier Purchase Bills Table */}
          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3.5">
              <h3 className="text-sm font-bold text-slate-900">
                Supplier Purchase Bills — Bill-wise Payables ({filteredPurchaseRows.length})
              </h3>
              <span className="font-mono text-xs font-bold text-[#0B2A63] tabular-nums">
                Filtered Due:{' '}
                {formatINR(filteredPurchaseRows.reduce((s, r) => s + r.summary.dueAmount, 0))}
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <th className="px-4 py-2.5 font-semibold">Entry / Supplier Bill</th>
                    <th className="px-4 py-2.5 font-semibold">Date</th>
                    <th className="px-4 py-2.5 font-semibold">Supplier</th>
                    <th className="px-4 py-2.5 font-semibold">Status</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Bill Total</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Paid</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Due Payable</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredPurchaseRows.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-4 py-8 text-center text-slate-500">
                        No supplier purchase bills match the selected filters.
                      </td>
                    </tr>
                  ) : (
                    filteredPurchaseRows.map(({ bill, summary }) => (
                      <tr key={bill.id} className="hover:bg-slate-50">
                        <td className="px-4 py-2.5">
                          <div className="font-mono font-bold text-[#0B2A63]">
                            {bill.supplierBillNo}
                          </div>
                          <div className="font-mono text-[11px] text-slate-500">
                            {bill.entryNo}
                          </div>
                        </td>
                        <td className="px-4 py-2.5 font-mono text-slate-600 tabular-nums">
                          {formatDateDisplay(bill.date)}
                        </td>
                        <td className="px-4 py-2.5 font-medium text-slate-900">
                          {bill.partyName}
                        </td>
                        <td className="px-4 py-2.5">
                          <StatusBadge status={summary.status} />
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono font-semibold text-slate-900 tabular-nums">
                          {formatINR(bill.grandTotal)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                          <div className="font-semibold text-[#179642]">
                            {formatINR(summary.totalPaid)}
                          </div>
                          {summary.voucherPaid > 0 && (
                            <div className="text-[10px] text-slate-500">
                              {summary.linkedVouchers.length} payment
                              {summary.linkedVouchers.length === 1 ? '' : 's'}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono font-bold tabular-nums">
                          <span
                            className={
                              summary.dueAmount > 0.01 ? 'text-red-700' : 'text-slate-400'
                            }
                          >
                            {formatINR(summary.dueAmount)}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-right whitespace-nowrap">
                          {summary.dueAmount > 0.01 ? (
                            <button
                              type="button"
                              onClick={() =>
                                openNewVoucherModal({
                                  type: 'payment',
                                  partyId: bill.partyId,
                                  linkedBillId: bill.id,
                                  suggestedAmount: summary.dueAmount,
                                  allocation: 'bill',
                                })
                              }
                              className="inline-flex min-h-[34px] items-center gap-1 rounded-md bg-[#0B2A63] px-3 py-1 text-[11px] font-semibold text-white hover:bg-[#08204c]"
                            >
                              <Link2 className="h-3.5 w-3.5" />
                              <span>Pay Bill</span>
                            </button>
                          ) : (
                            <span className="text-[11px] font-medium text-emerald-700">
                              Settled
                            </span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Supplier Account Balances */}
          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="border-b border-slate-200 px-5 py-3.5">
              <h3 className="text-sm font-bold text-slate-900">
                Supplier Accounts Summary (Opening Balance, Bill Dues &amp; On-Account Payments)
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <th className="px-4 py-2.5 font-semibold">Supplier</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Opening Bal</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Pending Bills</th>
                    <th className="px-4 py-2.5 text-right font-semibold">On-Account Pays</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Net Payable</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {supplierSummaries.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-6 text-center text-slate-500">
                        No supplier accounts found.
                      </td>
                    </tr>
                  ) : (
                    supplierSummaries.map((s) => (
                      <tr key={s.party.id} className="hover:bg-slate-50">
                        <td className="px-4 py-2.5">
                          <div className="font-semibold text-slate-900">{s.party.name}</div>
                          <div className="font-mono text-[11px] text-slate-500">
                            {s.party.gstin || s.party.phone || 'Supplier'}
                          </div>
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-600">
                          {formatINR(s.party.openingBalance)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                          {formatINR(s.billsDue)}{' '}
                          <span className="text-[11px] text-slate-500">
                            ({s.pendingBillsCount})
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#0B2A63]">
                          {formatINR(s.onAccountPayments)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono font-bold tabular-nums text-[#0B2A63]">
                          {formatINR(s.netBalance)}
                        </td>
                        <td className="px-4 py-2.5 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() =>
                              openNewVoucherModal({
                                type: 'payment',
                                partyId: s.party.id,
                                suggestedAmount: s.netBalance > 0 ? s.netBalance : undefined,
                                allocation: 'on-account',
                              })
                            }
                            className="inline-flex min-h-[32px] items-center gap-1 rounded border border-[#0B2A63]/30 bg-[#0B2A63]/5 px-2.5 py-1 text-[11px] font-semibold text-[#0B2A63] hover:bg-[#0B2A63]/10"
                          >
                            <Plus className="h-3 w-3" />
                            <span>On-Account Payment</span>
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* PAYMENT & RECEIPT ENTRIES TABLE (shown on all tabs, scoped to active tab) */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3.5">
          <h3 className="text-sm font-bold text-slate-900">
            {activeTab === 'receivables'
              ? `Recorded Customer Receipts (${filteredVouchers.length})`
              : activeTab === 'payables'
              ? `Recorded Supplier Payments (${filteredVouchers.length})`
              : `All Payment & Receipt Entries (${filteredVouchers.length})`}
          </h3>
          <span className="font-mono text-xs font-bold text-slate-700 tabular-nums">
            Total:{' '}
            {formatINR(filteredVouchers.reduce((sum, v) => sum + v.amount, 0))}
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <th className="px-4 py-2.5 font-semibold">Voucher No</th>
                <th className="px-4 py-2.5 font-semibold">Date</th>
                <th className="px-4 py-2.5 font-semibold">Type</th>
                <th className="px-4 py-2.5 font-semibold">Party</th>
                <th className="px-4 py-2.5 font-semibold">Allocation</th>
                <th className="px-4 py-2.5 font-semibold">Mode / Ref</th>
                <th className="px-4 py-2.5 text-right font-semibold">Amount</th>
                <th className="px-4 py-2.5 text-right font-semibold">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredVouchers.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-slate-500">
                    No payment or receipt entries recorded yet.
                  </td>
                </tr>
              ) : (
                filteredVouchers.map((v) => (
                  <tr key={v.id} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5 font-mono font-bold text-[#0B2A63]">
                      {v.voucherNo}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-slate-600 tabular-nums">
                      {formatDateDisplay(v.date)}
                    </td>
                    <td className="px-4 py-2.5">
                      <span
                        className={`inline-flex items-center rounded px-2 py-0.5 text-[11px] font-bold ${
                          v.type === 'receipt'
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-blue-100 text-[#0B2A63]'
                        }`}
                      >
                        {v.type === 'receipt' ? 'Receipt' : 'Payment'}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 font-medium text-slate-900">{v.partyName}</td>
                    <td className="px-4 py-2.5">
                      {v.linkedBillNo ? (
                        <span className="inline-flex items-center gap-1 rounded bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-[#0B2A63]">
                          <Link2 className="h-3 w-3" />
                          <span>Against {v.linkedBillNo}</span>
                        </span>
                      ) : (
                        <span className="text-[11px] text-slate-500">On Account</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-slate-600">
                      <div>{v.mode}</div>
                      {(v.reference || v.notes) && (
                        <div className="text-[11px] text-slate-400">
                          {[v.reference, v.notes].filter(Boolean).join(' · ')}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono font-bold text-slate-900 tabular-nums">
                      {formatINR(v.amount)}
                    </td>
                    <td className="px-4 py-2.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditVoucherModal(v)}
                          className="inline-flex min-h-[32px] items-center gap-1 rounded border border-amber-300 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-900 hover:bg-amber-100"
                          title="Edit entry"
                        >
                          <Pencil className="h-3 w-3" />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setPendingDelete(v)}
                          className="inline-flex min-h-[32px] items-center rounded border border-red-200 px-2 py-1 text-[11px] font-semibold text-red-600 hover:bg-red-50"
                          aria-label={`Delete ${v.voucherNo}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Record / Edit Receipt or Payment Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4">
          <form
            onSubmit={handleSaveVoucher}
            className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-xl"
          >
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                {editingVoucher
                  ? `Edit ${editingVoucher.type === 'receipt' ? 'Receipt' : 'Payment'} · ${editingVoucher.voucherNo}`
                  : vType === 'receipt'
                  ? 'Record Customer Receipt'
                  : 'Record Supplier Payment'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3.5">
              {!editingVoucher && (
                <div className="inline-flex w-full rounded-lg border border-slate-300 bg-slate-50 p-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      setVType('receipt');
                      setVPartyId(customers[0]?.id ?? '');
                      setVLinkedBillId('');
                    }}
                    className={`min-h-[36px] flex-1 rounded-md text-xs font-semibold ${
                      vType === 'receipt'
                        ? 'bg-[#179642] text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Customer Receipt
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setVType('payment');
                      setVPartyId(suppliers[0]?.id ?? '');
                      setVLinkedBillId('');
                    }}
                    className={`min-h-[36px] flex-1 rounded-md text-xs font-semibold ${
                      vType === 'payment'
                        ? 'bg-[#0B2A63] text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Supplier Payment
                  </button>
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  {vType === 'receipt' ? 'Customer *' : 'Supplier *'}
                </label>
                <select
                  required
                  value={vPartyId}
                  onChange={(e) => handleModalPartyChange(e.target.value)}
                  className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
                >
                  <option value="">Select {vType === 'receipt' ? 'customer' : 'supplier'}...</option>
                  {modalPartyList.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>

              {/* Allocation Toggle: Bill-Linked vs On Account */}
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Allocation Type
                </label>
                <div className="inline-flex w-full rounded-lg border border-slate-300 bg-slate-50 p-0.5">
                  <button
                    type="button"
                    onClick={() => setAllocationMode('bill')}
                    className={`min-h-[34px] flex-1 rounded-md text-xs font-semibold ${
                      allocationMode === 'bill'
                        ? 'bg-[#0B2A63] text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Against Specific Bill
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAllocationMode('on-account');
                      setVLinkedBillId('');
                    }}
                    className={`min-h-[34px] flex-1 rounded-md text-xs font-semibold ${
                      allocationMode === 'on-account'
                        ? 'bg-[#0B2A63] text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    On Account (General Ledger)
                  </button>
                </div>
              </div>

              {allocationMode === 'bill' && (
                <div>
                  <div className="mb-1 flex items-center justify-between">
                    <label className="text-xs font-semibold text-slate-600">
                      {vType === 'receipt' ? 'Link Sale Invoice *' : 'Link Purchase Bill *'}
                    </label>
                    {selectedModalBill && selectedModalBill.dueAmount > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          setVAmountStr(String(+selectedModalBill.dueAmount.toFixed(2)))
                        }
                        className="text-[11px] font-semibold text-[#179642] hover:underline"
                      >
                        Fill Full Due ({formatINR(selectedModalBill.dueAmount)})
                      </button>
                    )}
                  </div>
                  <select
                    value={vLinkedBillId}
                    onChange={(e) => {
                      const id = e.target.value;
                      setVLinkedBillId(id);
                      const found = modalPartyBills.find((b) => b.id === id);
                      if (found && found.dueAmount > 0 && !editingVoucher) {
                        setVAmountStr(String(+found.dueAmount.toFixed(2)));
                      }
                    }}
                    className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-xs"
                  >
                    <option value="">
                      {modalPartyBills.length === 0
                        ? 'No bills found for this party — switch to On Account'
                        : 'Select bill...'}
                    </option>
                    {modalPartyBills.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600">Date *</label>
                  <input
                    required
                    type="date"
                    value={vDate}
                    onChange={(e) => setVDate(e.target.value)}
                    className="min-h-[40px] w-full rounded-lg border border-slate-300 px-3 font-mono text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600">
                    Amount (₹) *
                  </label>
                  <input
                    required
                    type="number"
                    min={0.01}
                    step="0.01"
                    value={vAmountStr}
                    onChange={(e) => setVAmountStr(e.target.value)}
                    placeholder="0.00"
                    className="min-h-[40px] w-full rounded-lg border border-slate-300 px-3 font-mono text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600">Mode</label>
                  <select
                    value={vMode}
                    onChange={(e) => setVMode(e.target.value as typeof vMode)}
                    className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
                  >
                    <option value="UPI">UPI</option>
                    <option value="Cash">Cash</option>
                    <option value="Bank / NEFT">Bank / NEFT</option>
                    <option value="Cheque">Cheque</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600">
                    UTR / Cheque / Ref No.
                  </label>
                  <input
                    type="text"
                    value={vRef}
                    onChange={(e) => setVRef(e.target.value)}
                    placeholder="Optional reference"
                    className="min-h-[40px] w-full rounded-lg border border-slate-300 px-3 font-mono text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">Notes</label>
                <input
                  type="text"
                  value={vNotes}
                  onChange={(e) => setVNotes(e.target.value)}
                  placeholder="Optional remarks"
                  className="min-h-[40px] w-full rounded-lg border border-slate-300 px-3 text-sm"
                />
              </div>

              {modalError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
                  {modalError}
                </div>
              )}
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="min-h-[40px] rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                className={`min-h-[40px] rounded-lg px-4 py-2 text-xs font-semibold text-white ${
                  vType === 'receipt'
                    ? 'bg-[#179642] hover:bg-[#137c36]'
                    : 'bg-[#0B2A63] hover:bg-[#08204c]'
                }`}
              >
                {editingVoucher ? 'Update Entry' : 'Save Entry'}
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmModal
        open={Boolean(pendingDelete)}
        title={`Delete ${pendingDelete?.voucherNo ?? ''}?`}
        description="Deleting this payment/receipt entry will recalculate the party ledger balance and linked bill due status across all views."
        confirmLabel="Delete Entry"
        tone="danger"
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => {
          if (pendingDelete) {
            onDeleteVoucher(pendingDelete.id);
            setFeedback(
              `Deleted ${pendingDelete.voucherNo} (${formatINR(pendingDelete.amount)}) and synced paid/due statuses.`
            );
          }
          setPendingDelete(null);
        }}
      />
    </div>
  );
};
