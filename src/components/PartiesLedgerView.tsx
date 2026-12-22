import React, { useMemo, useState } from 'react';
import { Link2, Pencil, Plus, ReceiptText, Search, Trash2, X } from 'lucide-react';
import {
  CustomerCategory,
  ErpDatabase,
  LedgerVoucher,
  Party,
  PartyType,
  PaymentMode,
} from '../types/erp';
import {
  computePartyBalance,
  extractStateCodeFromGstin,
  formatDateDisplay,
  formatINR,
  generateId,
  generateNextVoucherNo,
  getPurchaseBillPaymentSummary,
  getSaleBillPaymentSummary,
  getTodayIso,
} from '../utils/formatters';
import { ConfirmModal } from './ConfirmModal';

interface PartiesLedgerViewProps {
  db: ErpDatabase;
  onAddParty: (party: Party) => void;
  onUpdateParty: (party: Party) => void;
  onAddVoucher: (voucher: LedgerVoucher) => void;
  onUpdateVoucher: (voucher: LedgerVoucher) => void;
  onDeleteVoucher: (voucherId: string) => void;
}

export const PartiesLedgerView: React.FC<PartiesLedgerViewProps> = ({
  db,
  onAddParty,
  onUpdateParty,
  onAddVoucher,
  onUpdateVoucher,
  onDeleteVoucher,
}) => {
  const [filterType, setFilterType] = useState<'all' | 'customer' | 'doctor' | 'supplier'>('all');
  const [search, setSearch] = useState('');
  const [selectedPartyId, setSelectedPartyId] = useState<string>(db.parties[0]?.id ?? '');
  const [feedback, setFeedback] = useState('');

  // Add / Edit Party Modal
  const [showPartyModal, setShowPartyModal] = useState(false);
  const [editingParty, setEditingParty] = useState<Party | null>(null);
  const [pName, setPName] = useState('');
  const [pType, setPType] = useState<PartyType>('customer');
  const [pCustomerCategory, setPCustomerCategory] = useState<CustomerCategory>('pharmacy');
  const [pDoctorRegNo, setPDoctorRegNo] = useState('');
  const [pGstin, setPGstin] = useState('');
  const [pStateCode, setPStateCode] = useState('33');
  const [pDlNo, setPDlNo] = useState('');
  const [pPhone, setPPhone] = useState('');
  const [pAddress, setPAddress] = useState('');
  const [pOpening, setPOpening] = useState<string>('0');
  const [pCreditLimit, setPCreditLimit] = useState<string>('100000');

  // Add / Edit Receipt / Payment Modal
  const [showVoucherModal, setShowVoucherModal] = useState(false);
  const [editingVoucher, setEditingVoucher] = useState<LedgerVoucher | null>(null);
  const [vDate, setVDate] = useState(getTodayIso());
  const [vAmountStr, setVAmountStr] = useState<string>('');
  const [vMode, setVMode] = useState<Exclude<PaymentMode, 'Credit'>>('UPI');
  const [vAllocation, setVAllocation] = useState<'on-account' | 'bill'>('on-account');
  const [vLinkedBillId, setVLinkedBillId] = useState<string>('');
  const [vRef, setVRef] = useState('');
  const [vNotes, setVNotes] = useState('');
  const [voucherError, setVoucherError] = useState('');

  // Delete voucher confirmation
  const [pendingDeleteVoucher, setPendingDeleteVoucher] = useState<LedgerVoucher | null>(null);

  const filteredParties = useMemo(() => {
    const q = search.trim().toLowerCase();
    return db.parties.filter((p) => {
      if (filterType === 'doctor') {
        if (!(p.type === 'customer' && p.customerCategory === 'doctor')) return false;
      } else if (filterType !== 'all' && p.type !== filterType) {
        return false;
      }
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.gstin.toLowerCase().includes(q) ||
        p.phone.toLowerCase().includes(q) ||
        (p.doctorRegNo || '').toLowerCase().includes(q)
      );
    });
  }, [db.parties, filterType, search]);

  const activeParty =
    db.parties.find((p) => p.id === selectedPartyId) ?? filteredParties[0];

  const activePartyBalance = activeParty
    ? computePartyBalance(activeParty, db.sales, db.purchases, db.vouchers)
    : 0;

  // Bills available to link for activeParty in the Receipt/Payment modal
  const activePartyBills = useMemo(() => {
    if (!activeParty) return [];
    const vouchersWithoutSelf = editingVoucher
      ? db.vouchers.filter((v) => v.id !== editingVoucher.id)
      : db.vouchers;

    if (activeParty.type === 'customer') {
      return db.sales
        .filter((s) => s.partyId === activeParty.id && s.billType !== 'credit-note')
        .map((inv) => {
          const sum = getSaleBillPaymentSummary(inv, vouchersWithoutSelf);
          return {
            id: inv.id,
            billNo: inv.invoiceNo,
            date: inv.date,
            dueAmount: sum.dueAmount,
            label: `${inv.invoiceNo} · ${formatDateDisplay(inv.date)} · Total ${formatINR(inv.grandTotal)} · Due ${formatINR(sum.dueAmount)}`,
          };
        })
        .sort((a, b) => b.dueAmount - a.dueAmount || b.date.localeCompare(a.date));
    }

    return db.purchases
      .filter((p) => p.partyId === activeParty.id)
      .map((bill) => {
        const sum = getPurchaseBillPaymentSummary(bill, vouchersWithoutSelf);
        return {
          id: bill.id,
          billNo: bill.supplierBillNo,
          date: bill.date,
          dueAmount: sum.dueAmount,
          label: `${bill.supplierBillNo} (${bill.entryNo}) · ${formatDateDisplay(bill.date)} · Total ${formatINR(bill.grandTotal)} · Due ${formatINR(sum.dueAmount)}`,
        };
      })
      .sort((a, b) => b.dueAmount - a.dueAmount || b.date.localeCompare(a.date));
  }, [activeParty, db.sales, db.purchases, db.vouchers, editingVoucher]);

  const ledgerEntries = useMemo(() => {
    if (!activeParty) return [];
    const rows: Array<{
      id: string;
      kind: 'opening' | 'sale' | 'purchase' | 'voucher';
      date: string;
      sortKey: string;
      refNo: string;
      particulars: string;
      subLabel?: string;
      debit: number;
      credit: number;
      voucher?: LedgerVoucher;
    }> = [];

    if (activeParty.openingBalance !== 0) {
      rows.push({
        id: 'opening',
        kind: 'opening',
        date: '',
        sortKey: '0000-00-00',
        refNo: 'OPN',
        particulars: 'Opening Balance',
        debit: activeParty.type === 'customer' ? activeParty.openingBalance : 0,
        credit: activeParty.type === 'supplier' ? activeParty.openingBalance : 0,
      });
    }

    if (activeParty.type === 'customer') {
      db.sales
        .filter((s) => s.partyId === activeParty.id)
        .forEach((s) => {
          const sum = getSaleBillPaymentSummary(s, db.vouchers);
          const statusLabel =
            s.billType === 'credit-note'
              ? 'Credit Note'
              : sum.status === 'paid'
              ? 'Paid'
              : sum.status === 'partial'
              ? `Partial (Due ${formatINR(sum.dueAmount)})`
              : 'Credit Due';
          rows.push({
            id: s.id,
            kind: 'sale',
            date: s.date,
            sortKey: `${s.date}_${s.createdAt || ''}`,
            refNo: s.invoiceNo,
            particulars:
              s.billType === 'credit-note'
                ? 'Sales Return / Credit Note'
                : `Sale Bill (${s.paymentMode})`,
            subLabel: statusLabel,
            debit: s.billType === 'credit-note' ? 0 : s.grandTotal,
            credit:
              s.billType === 'credit-note'
                ? s.grandTotal
                : s.paidAmount > 0
                ? s.paidAmount
                : 0,
          });
        });
      db.vouchers
        .filter((v) => v.partyId === activeParty.id && v.type === 'receipt')
        .forEach((v) => {
          rows.push({
            id: v.id,
            kind: 'voucher',
            date: v.date,
            sortKey: `${v.date}_${v.createdAt || ''}`,
            refNo: v.voucherNo,
            particulars: `Receipt · ${v.mode}${v.reference ? ` (${v.reference})` : ''}`,
            subLabel: v.linkedBillNo
              ? `Against ${v.linkedBillNo}${v.notes ? ` · ${v.notes}` : ''}`
              : v.notes
              ? `On Account · ${v.notes}`
              : 'On Account',
            debit: 0,
            credit: v.amount,
            voucher: v,
          });
        });
    } else {
      db.purchases
        .filter((p) => p.partyId === activeParty.id)
        .forEach((p) => {
          const sum = getPurchaseBillPaymentSummary(p, db.vouchers);
          const statusLabel =
            sum.status === 'paid'
              ? 'Paid'
              : sum.status === 'partial'
              ? `Partial (Due ${formatINR(sum.dueAmount)})`
              : 'Credit Due';
          rows.push({
            id: p.id,
            kind: 'purchase',
            date: p.date,
            sortKey: `${p.date}_${p.createdAt || ''}`,
            refNo: p.supplierBillNo,
            particulars: `Purchase (${p.entryNo}) · ${p.paymentMode}`,
            subLabel: statusLabel,
            debit: p.paidAmount > 0 ? p.paidAmount : 0,
            credit: p.grandTotal,
          });
        });
      db.vouchers
        .filter((v) => v.partyId === activeParty.id && v.type === 'payment')
        .forEach((v) => {
          rows.push({
            id: v.id,
            kind: 'voucher',
            date: v.date,
            sortKey: `${v.date}_${v.createdAt || ''}`,
            refNo: v.voucherNo,
            particulars: `Payment · ${v.mode}${v.reference ? ` (${v.reference})` : ''}`,
            subLabel: v.linkedBillNo
              ? `Against ${v.linkedBillNo}${v.notes ? ` · ${v.notes}` : ''}`
              : v.notes
              ? `On Account · ${v.notes}`
              : 'On Account',
            debit: v.amount,
            credit: 0,
            voucher: v,
          });
        });
    }

    const sorted = rows.sort((a, b) => a.sortKey.localeCompare(b.sortKey));
    let running = 0;
    return sorted.map((r) => {
      running =
        activeParty.type === 'customer'
          ? running + r.debit - r.credit
          : running + r.credit - r.debit;
      return { ...r, balance: running };
    });
  }, [activeParty, db.sales, db.purchases, db.vouchers]);

  const openAddPartyModal = () => {
    setEditingParty(null);
    setPName('');
    setPType('customer');
    setPCustomerCategory('pharmacy');
    setPDoctorRegNo('');
    setPGstin('');
    setPStateCode('33');
    setPDlNo('');
    setPPhone('');
    setPAddress('');
    setPOpening('0');
    setPCreditLimit('100000');
    setShowPartyModal(true);
  };

  const openEditPartyModal = (party: Party) => {
    setEditingParty(party);
    setPName(party.name);
    setPType(party.type);
    setPCustomerCategory(party.customerCategory ?? 'pharmacy');
    setPDoctorRegNo(party.doctorRegNo ?? '');
    setPGstin(party.gstin);
    setPStateCode(party.stateCode || extractStateCodeFromGstin(party.gstin));
    setPDlNo(party.dlNo);
    setPPhone(party.phone);
    setPAddress(party.address);
    setPOpening(String(party.openingBalance ?? 0));
    setPCreditLimit(String(party.creditLimit ?? 0));
    setShowPartyModal(true);
  };

  const handleSaveParty = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pName.trim()) return;
    const now = new Date().toISOString();
    const cleanGstin = pGstin.trim().toUpperCase();
    const resolvedStateCode =
      pStateCode.trim().padStart(2, '0') || extractStateCodeFromGstin(cleanGstin);
    const resolvedCategory: CustomerCategory | undefined =
      pType === 'customer' ? pCustomerCategory : undefined;
    const resolvedDoctorRegNo =
      pType === 'customer' && pCustomerCategory === 'doctor'
        ? pDoctorRegNo.trim().toUpperCase() || undefined
        : undefined;

    if (editingParty) {
      const updated: Party = {
        ...editingParty,
        name: pName.trim().toUpperCase(),
        type: pType,
        customerCategory: resolvedCategory,
        doctorRegNo: resolvedDoctorRegNo,
        gstin: cleanGstin,
        dlNo: pDlNo.trim().toUpperCase(),
        phone: pPhone.trim(),
        address: pAddress.trim(),
        stateCode: resolvedStateCode,
        creditLimit: Math.max(0, Number(pCreditLimit) || 0),
        openingBalance: Number(pOpening) || 0,
        updatedAt: now,
      };
      onUpdateParty(updated);
      setShowPartyModal(false);
      setEditingParty(null);
      setFeedback(`Updated party details for ${updated.name}.`);
      return;
    }

    const party: Party = {
      id: generateId('pty'),
      name: pName.trim().toUpperCase(),
      type: pType,
      customerCategory: resolvedCategory,
      doctorRegNo: resolvedDoctorRegNo,
      gstin: cleanGstin,
      dlNo: pDlNo.trim().toUpperCase(),
      phone: pPhone.trim(),
      address: pAddress.trim(),
      stateCode: resolvedStateCode,
      creditLimit: Math.max(0, Number(pCreditLimit) || 0),
      openingBalance: Number(pOpening) || 0,
      updatedAt: now,
    };
    onAddParty(party);
    setSelectedPartyId(party.id);
    setShowPartyModal(false);
    setFeedback(`Added ${party.name} to party directory.`);
  };

  const openNewVoucherModal = () => {
    setEditingVoucher(null);
    setVDate(getTodayIso());
    setVAmountStr('');
    setVMode('UPI');
    setVAllocation('on-account');
    setVLinkedBillId('');
    setVRef('');
    setVNotes('');
    setVoucherError('');
    setShowVoucherModal(true);
  };

  const openEditVoucherModal = (voucher: LedgerVoucher) => {
    setEditingVoucher(voucher);
    setVDate(voucher.date);
    setVAmountStr(String(voucher.amount));
    setVMode(voucher.mode);
    setVAllocation(voucher.linkedBillId ? 'bill' : 'on-account');
    setVLinkedBillId(voucher.linkedBillId ?? '');
    setVRef(voucher.reference || '');
    setVNotes(voucher.notes || '');
    setVoucherError('');
    setShowVoucherModal(true);
  };

  const handleSaveVoucher = (e: React.FormEvent) => {
    e.preventDefault();
    setVoucherError('');
    const amount = Number(vAmountStr);
    if (!activeParty || !Number.isFinite(amount) || amount <= 0) {
      setVoucherError('Enter a valid amount greater than zero.');
      return;
    }
    if (vAllocation === 'bill' && !vLinkedBillId) {
      setVoucherError('Select a bill to link, or switch to On Account.');
      return;
    }

    const now = new Date().toISOString();
    const vType = activeParty.type === 'customer' ? 'receipt' : 'payment';
    const linkedBill =
      vAllocation === 'bill'
        ? activePartyBills.find((b) => b.id === vLinkedBillId)
        : undefined;

    if (editingVoucher) {
      const updated: LedgerVoucher = {
        ...editingVoucher,
        date: vDate,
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
      setShowVoucherModal(false);
      setEditingVoucher(null);
      setFeedback(`Updated ${updated.voucherNo} (${formatINR(updated.amount)}).`);
      return;
    }

    const voucherNo = generateNextVoucherNo(db.vouchers, vType);
    onAddVoucher({
      id: generateId('vch'),
      voucherNo,
      date: vDate,
      type: vType,
      partyId: activeParty.id,
      partyName: activeParty.name,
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
    });
    setShowVoucherModal(false);
    setFeedback(`Recorded ${voucherNo} (${formatINR(amount)}) for ${activeParty.name}.`);
  };

  const selectedModalBill = activePartyBills.find((b) => b.id === vLinkedBillId);

  return (
    <div className="space-y-5">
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

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap rounded-lg border border-slate-200 bg-slate-100 p-1">
          {[
            { id: 'all', label: `All (${db.parties.length})` },
            { id: 'customer', label: 'Customers' },
            {
              id: 'doctor',
              label: `Doctors (${db.parties.filter((p) => p.type === 'customer' && p.customerCategory === 'doctor').length})`,
            },
            { id: 'supplier', label: 'Suppliers' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilterType(tab.id as typeof filterType)}
              className={`min-h-[36px] rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                filterType === tab.id
                  ? 'bg-white text-[#0B2A63] shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search party, GSTIN, reg no, mobile..."
              className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-xs"
            />
          </div>
          <button
            type="button"
            onClick={openAddPartyModal}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#0B2A63] px-4 py-2 text-xs font-semibold text-white hover:bg-[#08204c]"
          >
            <Plus className="h-4 w-4" />
            <span>Add Party</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Party Directory */}
        <div className="rounded-xl border border-slate-200 bg-white xl:col-span-5">
          <div className="border-b border-slate-200 px-4 py-3 text-xs font-bold text-slate-700">
            Accounts Directory
          </div>
          <div className="max-h-[540px] divide-y divide-slate-100 overflow-y-auto">
            {filteredParties.map((p) => {
              const bal = computePartyBalance(p, db.sales, db.purchases, db.vouchers);
              const selected = activeParty?.id === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setSelectedPartyId(p.id)}
                  className={`flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors ${
                    selected ? 'bg-[#0B2A63]/5' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-xs font-bold text-slate-900">{p.name}</span>
                      {p.type === 'customer' && p.customerCategory === 'doctor' && (
                        <span className="shrink-0 rounded bg-teal-100 px-1.5 py-0.5 text-[10px] font-bold text-teal-800">
                          Doctor
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-500">
                      {p.type === 'customer'
                        ? p.customerCategory === 'doctor'
                          ? 'Doctor (Customer)'
                          : 'Customer'
                        : 'Supplier'}{' '}
                      ·{' '}
                      <span className="font-mono">
                        {p.customerCategory === 'doctor' && p.doctorRegNo
                          ? `Reg: ${p.doctorRegNo}`
                          : p.gstin || 'Unregistered'}
                      </span>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div
                      className={`font-mono text-xs font-bold tabular-nums ${
                        p.type === 'customer' ? 'text-[#179642]' : 'text-[#0B2A63]'
                      }`}
                    >
                      {formatINR(bal)}
                    </div>
                    <div className="text-[10px] text-slate-400">
                      {p.type === 'customer' ? 'Receivable' : 'Payable'}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Ledger Statement */}
        <div className="rounded-xl border border-slate-200 bg-white xl:col-span-7">
          {activeParty ? (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 p-5">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-base font-bold text-slate-900">{activeParty.name}</h3>
                    <span
                      className={`rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                        activeParty.type === 'customer'
                          ? activeParty.customerCategory === 'doctor'
                            ? 'bg-teal-100 text-teal-800'
                            : 'bg-emerald-100 text-emerald-800'
                          : 'bg-blue-100 text-[#0B2A63]'
                      }`}
                    >
                      {activeParty.type === 'customer' && activeParty.customerCategory === 'doctor'
                        ? 'Customer · Doctor'
                        : activeParty.type}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-500">
                    {activeParty.customerCategory === 'doctor' && (
                      <>
                        <span>
                          Reg. No.:{' '}
                          <strong className="font-mono text-teal-800">
                            {activeParty.doctorRegNo || 'N/A'}
                          </strong>
                        </span>
                        <span>·</span>
                      </>
                    )}
                    <span>
                      GSTIN: <strong className="font-mono">{activeParty.gstin || 'N/A'}</strong>
                    </span>
                    <span>·</span>
                    <span>
                      D.L.: <strong className="font-mono">{activeParty.dlNo || 'N/A'}</strong>
                    </span>
                    <span>·</span>
                    <span>
                      Ph: <strong className="font-mono">{activeParty.phone || 'N/A'}</strong>
                    </span>
                  </div>
                  {activeParty.address && (
                    <div className="mt-1 text-xs text-slate-500">{activeParty.address}</div>
                  )}
                  <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-mono text-slate-600 tabular-nums">
                    <span>
                      Opening: <strong>{formatINR(activeParty.openingBalance)}</strong>
                    </span>
                    <span>
                      Credit Limit:{' '}
                      <strong
                        className={
                          activeParty.creditLimit > 0 &&
                          activePartyBalance > activeParty.creditLimit
                            ? 'text-red-600'
                            : 'text-slate-800'
                        }
                      >
                        {formatINR(activeParty.creditLimit)}
                      </strong>
                    </span>
                    <span>
                      Closing:{' '}
                      <strong
                        className={
                          activeParty.type === 'customer'
                            ? 'text-[#179642]'
                            : 'text-[#0B2A63]'
                        }
                      >
                        {formatINR(activePartyBalance)}
                      </strong>
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => openEditPartyModal(activeParty)}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-950 hover:bg-amber-100 whitespace-nowrap"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    <span>Edit Party</span>
                  </button>
                  <button
                    type="button"
                    onClick={openNewVoucherModal}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#179642] px-4 py-2 text-xs font-semibold text-white hover:bg-[#137c36] whitespace-nowrap"
                  >
                    <ReceiptText className="h-4 w-4" />
                    <span>
                      {activeParty.type === 'customer' ? 'Record Receipt' : 'Record Payment'}
                    </span>
                  </button>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                      <th className="px-4 py-2.5 font-semibold">Date</th>
                      <th className="px-4 py-2.5 font-semibold">Ref No</th>
                      <th className="px-4 py-2.5 font-semibold">Particulars</th>
                      <th className="px-4 py-2.5 text-right font-semibold">Debit</th>
                      <th className="px-4 py-2.5 text-right font-semibold">Credit</th>
                      <th className="px-4 py-2.5 text-right font-semibold">Balance</th>
                      <th className="px-4 py-2.5 text-right font-semibold">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {ledgerEntries.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                          No transactions recorded for this party yet.
                        </td>
                      </tr>
                    ) : (
                      ledgerEntries.map((row) => (
                        <tr key={row.id} className="hover:bg-slate-50">
                          <td className="px-4 py-2.5 font-mono text-slate-600 tabular-nums">
                            {row.date ? formatDateDisplay(row.date) : '-'}
                          </td>
                          <td className="px-4 py-2.5 font-mono font-semibold text-slate-800">
                            {row.refNo}
                          </td>
                          <td className="px-4 py-2.5 text-slate-700">
                            <div>{row.particulars}</div>
                            {row.subLabel && (
                              <div className="mt-0.5 flex items-center gap-1 text-[11px] text-slate-500">
                                {row.voucher?.linkedBillNo && (
                                  <Link2 className="h-3 w-3 text-[#0B2A63]" />
                                )}
                                <span>{row.subLabel}</span>
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                            {row.debit > 0 ? formatINR(row.debit) : '-'}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                            {row.credit > 0 ? formatINR(row.credit) : '-'}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono font-bold text-slate-900 tabular-nums">
                            {formatINR(row.balance)}
                          </td>
                          <td className="px-4 py-2.5 text-right whitespace-nowrap">
                            {row.voucher ? (
                              <div className="inline-flex items-center justify-end gap-1">
                                <button
                                  type="button"
                                  onClick={() => openEditVoucherModal(row.voucher!)}
                                  className="inline-flex min-h-[30px] items-center gap-1 rounded border border-amber-300 bg-amber-50 px-2 py-1 text-[11px] font-semibold text-amber-900 hover:bg-amber-100"
                                  title="Edit payment/receipt"
                                >
                                  <Pencil className="h-3 w-3" />
                                  <span>Edit</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setPendingDeleteVoucher(row.voucher!)}
                                  className="inline-flex min-h-[30px] items-center rounded border border-red-200 px-1.5 py-1 text-red-600 hover:bg-red-50"
                                  title="Delete payment/receipt"
                                  aria-label={`Delete ${row.voucher.voucherNo}`}
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            ) : (
                              <span className="text-[11px] text-slate-300">—</span>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </>
          ) : (
            <div className="p-8 text-center text-sm text-slate-500">
              Select a party from the directory to view its ledger statement.
            </div>
          )}
        </div>
      </div>

      {/* Add / Edit Party Modal */}
      {showPartyModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4">
          <form
            onSubmit={handleSaveParty}
            className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-xl"
          >
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                {editingParty ? `Edit Party · ${editingParty.name}` : 'Add Customer / Supplier'}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setShowPartyModal(false);
                  setEditingParty(null);
                }}
                className="rounded p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  {pType === 'customer' && pCustomerCategory === 'doctor'
                    ? 'Doctor / Clinic Name *'
                    : 'Party Name *'}
                </label>
                <input
                  required
                  type="text"
                  value={pName}
                  onChange={(e) => setPName(e.target.value)}
                  placeholder={
                    pType === 'customer' && pCustomerCategory === 'doctor'
                      ? 'e.g. DR. RAMESH KUMAR CLINIC'
                      : 'e.g. BALAJI MEDICALS'
                  }
                  className="min-h-[40px] w-full rounded-lg border border-slate-300 px-3 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Account Type
                </label>
                <select
                  value={pType}
                  onChange={(e) => setPType(e.target.value as PartyType)}
                  className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
                >
                  <option value="customer">Customer (Debtor)</option>
                  <option value="supplier">Supplier (Creditor)</option>
                </select>
              </div>
              {pType === 'customer' ? (
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600">
                    Customer Type
                  </label>
                  <select
                    value={pCustomerCategory}
                    onChange={(e) => setPCustomerCategory(e.target.value as CustomerCategory)}
                    className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
                  >
                    <option value="pharmacy">Medical Shop / Retailer</option>
                    <option value="doctor">Doctor</option>
                  </select>
                </div>
              ) : (
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600">
                    Mobile / Phone
                  </label>
                  <input
                    type="text"
                    value={pPhone}
                    onChange={(e) => setPPhone(e.target.value)}
                    className="min-h-[40px] w-full rounded-lg border border-slate-300 px-3 font-mono text-sm"
                  />
                </div>
              )}

              {pType === 'customer' && (
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600">
                    Mobile / Phone
                  </label>
                  <input
                    type="text"
                    value={pPhone}
                    onChange={(e) => setPPhone(e.target.value)}
                    className="min-h-[40px] w-full rounded-lg border border-slate-300 px-3 font-mono text-sm"
                  />
                </div>
              )}

              {pType === 'customer' && pCustomerCategory === 'doctor' && (
                <div>
                  <label className="mb-1 block text-xs font-semibold text-teal-800">
                    Doctor Registration No.
                  </label>
                  <input
                    type="text"
                    value={pDoctorRegNo}
                    onChange={(e) => setPDoctorRegNo(e.target.value)}
                    placeholder="e.g. TNMC-84521"
                    className="min-h-[40px] w-full rounded-lg border border-teal-400 bg-teal-50/30 px-3 font-mono text-sm"
                  />
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  GSTIN (Optional)
                </label>
                <input
                  type="text"
                  value={pGstin}
                  onChange={(e) => {
                    const val = e.target.value;
                    setPGstin(val);
                    if (val.trim().length >= 2 && /^\d{2}/.test(val.trim())) {
                      setPStateCode(val.trim().slice(0, 2));
                    }
                  }}
                  placeholder="33..."
                  className="min-h-[40px] w-full rounded-lg border border-slate-300 px-3 font-mono text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  State Code
                </label>
                <input
                  type="text"
                  maxLength={2}
                  value={pStateCode}
                  onChange={(e) => setPStateCode(e.target.value.replace(/\D/g, '').slice(0, 2))}
                  placeholder="33"
                  className="min-h-[40px] w-full rounded-lg border border-slate-300 px-3 font-mono text-sm"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Drug Licence No.
                </label>
                <input
                  type="text"
                  value={pDlNo}
                  onChange={(e) => setPDlNo(e.target.value)}
                  className="min-h-[40px] w-full rounded-lg border border-slate-300 px-3 font-mono text-sm"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-semibold text-slate-600">Address</label>
                <input
                  type="text"
                  value={pAddress}
                  onChange={(e) => setPAddress(e.target.value)}
                  className="min-h-[40px] w-full rounded-lg border border-slate-300 px-3 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Opening Balance (₹)
                </label>
                <input
                  type="number"
                  step="0.01"
                  value={pOpening}
                  onChange={(e) => setPOpening(e.target.value)}
                  className="min-h-[40px] w-full rounded-lg border border-slate-300 px-3 font-mono text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Credit Limit (₹)
                </label>
                <input
                  type="number"
                  min={0}
                  step="100"
                  value={pCreditLimit}
                  onChange={(e) => setPCreditLimit(e.target.value)}
                  className="min-h-[40px] w-full rounded-lg border border-slate-300 px-3 font-mono text-sm"
                />
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setShowPartyModal(false);
                  setEditingParty(null);
                }}
                className="min-h-[40px] rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="min-h-[40px] rounded-lg bg-[#0B2A63] px-4 py-2 text-xs font-semibold text-white"
              >
                {editingParty ? 'Update Party' : 'Save Party'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Record / Edit Receipt / Payment Modal */}
      {showVoucherModal && activeParty && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4">
          <form
            onSubmit={handleSaveVoucher}
            className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                {editingVoucher
                  ? `Edit ${editingVoucher.type === 'receipt' ? 'Receipt' : 'Payment'} · ${editingVoucher.voucherNo}`
                  : activeParty.type === 'customer'
                  ? `Record Receipt · ${activeParty.name}`
                  : `Record Payment · ${activeParty.name}`}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setShowVoucherModal(false);
                  setEditingVoucher(null);
                }}
                className="rounded p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Allocation
                </label>
                <div className="inline-flex w-full rounded-lg border border-slate-300 bg-slate-50 p-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      setVAllocation('on-account');
                      setVLinkedBillId('');
                    }}
                    className={`min-h-[34px] flex-1 rounded-md text-xs font-semibold ${
                      vAllocation === 'on-account'
                        ? 'bg-[#0B2A63] text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    On Account
                  </button>
                  <button
                    type="button"
                    onClick={() => setVAllocation('bill')}
                    className={`min-h-[34px] flex-1 rounded-md text-xs font-semibold ${
                      vAllocation === 'bill'
                        ? 'bg-[#0B2A63] text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Against Specific Bill
                  </button>
                </div>
              </div>

              {vAllocation === 'bill' && (
                <div>
                  <div className="mb-1 flex items-center justify-between">
                    <label className="text-xs font-semibold text-slate-600">
                      {activeParty.type === 'customer' ? 'Sale Invoice *' : 'Purchase Bill *'}
                    </label>
                    {selectedModalBill && selectedModalBill.dueAmount > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          setVAmountStr(String(+selectedModalBill.dueAmount.toFixed(2)))
                        }
                        className="text-[11px] font-semibold text-[#179642] hover:underline"
                      >
                        Fill Due ({formatINR(selectedModalBill.dueAmount)})
                      </button>
                    )}
                  </div>
                  <select
                    value={vLinkedBillId}
                    onChange={(e) => {
                      const id = e.target.value;
                      setVLinkedBillId(id);
                      const found = activePartyBills.find((b) => b.id === id);
                      if (found && found.dueAmount > 0 && !editingVoucher) {
                        setVAmountStr(String(+found.dueAmount.toFixed(2)));
                      }
                    }}
                    className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-xs"
                  >
                    <option value="">
                      {activePartyBills.length === 0
                        ? 'No bills found for this party'
                        : 'Select bill...'}
                    </option>
                    {activePartyBills.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">Date</label>
                <input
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
                  UTR / Cheque / Reference No.
                </label>
                <input
                  type="text"
                  value={vRef}
                  onChange={(e) => setVRef(e.target.value)}
                  className="min-h-[40px] w-full rounded-lg border border-slate-300 px-3 font-mono text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">Notes</label>
                <input
                  type="text"
                  value={vNotes}
                  onChange={(e) => setVNotes(e.target.value)}
                  className="min-h-[40px] w-full rounded-lg border border-slate-300 px-3 text-sm"
                />
              </div>
              {voucherError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
                  {voucherError}
                </div>
              )}
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setShowVoucherModal(false);
                  setEditingVoucher(null);
                }}
                className="min-h-[40px] rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="min-h-[40px] rounded-lg bg-[#179642] px-4 py-2 text-xs font-semibold text-white"
              >
                {editingVoucher ? 'Update Entry' : 'Save Voucher'}
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmModal
        open={Boolean(pendingDeleteVoucher)}
        title={`Delete ${pendingDeleteVoucher?.voucherNo ?? ''}?`}
        description="Deleting this payment/receipt entry removes it from the party ledger and recalculates linked bill balances across all views."
        confirmLabel="Delete Entry"
        tone="danger"
        onCancel={() => setPendingDeleteVoucher(null)}
        onConfirm={() => {
          if (pendingDeleteVoucher) {
            onDeleteVoucher(pendingDeleteVoucher.id);
            setFeedback(
              `Deleted ${pendingDeleteVoucher.voucherNo} (${formatINR(pendingDeleteVoucher.amount)}).`
            );
          }
          setPendingDeleteVoucher(null);
        }}
      />
    </div>
  );
};
