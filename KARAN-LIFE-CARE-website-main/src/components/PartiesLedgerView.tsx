import React, { useMemo, useState } from 'react';
import { Plus, ReceiptText, Search, X } from 'lucide-react';
import {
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
  getTodayIso,
} from '../utils/formatters';

interface PartiesLedgerViewProps {
  db: ErpDatabase;
  onAddParty: (party: Party) => void;
  onAddVoucher: (voucher: LedgerVoucher) => void;
}

export const PartiesLedgerView: React.FC<PartiesLedgerViewProps> = ({
  db,
  onAddParty,
  onAddVoucher,
}) => {
  const [filterType, setFilterType] = useState<'all' | PartyType>('all');
  const [search, setSearch] = useState('');
  const [selectedPartyId, setSelectedPartyId] = useState<string>(db.parties[0]?.id ?? '');

  // Add Party Modal
  const [showAddParty, setShowAddParty] = useState(false);
  const [pName, setPName] = useState('');
  const [pType, setPType] = useState<PartyType>('customer');
  const [pGstin, setPGstin] = useState('');
  const [pDlNo, setPDlNo] = useState('');
  const [pPhone, setPPhone] = useState('');
  const [pAddress, setPAddress] = useState('');
  const [pOpening, setPOpening] = useState(0);

  // Add Receipt / Payment Modal
  const [showVoucherModal, setShowVoucherModal] = useState(false);
  const [vDate, setVDate] = useState(getTodayIso());
  const [vAmount, setVAmount] = useState<number>(0);
  const [vMode, setVMode] = useState<Exclude<PaymentMode, 'Credit'>>('UPI');
  const [vRef, setVRef] = useState('');
  const [vNotes, setVNotes] = useState('');

  const filteredParties = useMemo(() => {
    const q = search.trim().toLowerCase();
    return db.parties.filter((p) => {
      if (filterType !== 'all' && p.type !== filterType) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.gstin.toLowerCase().includes(q) ||
        p.phone.toLowerCase().includes(q)
      );
    });
  }, [db.parties, filterType, search]);

  const activeParty =
    db.parties.find((p) => p.id === selectedPartyId) ?? filteredParties[0];

  const ledgerEntries = useMemo(() => {
    if (!activeParty) return [];
    const rows: Array<{
      id: string;
      date: string;
      refNo: string;
      particulars: string;
      debit: number;
      credit: number;
    }> = [];

    if (activeParty.openingBalance !== 0) {
      rows.push({
        id: 'opening',
        date: '',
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
          rows.push({
            id: s.id,
            date: s.date,
            refNo: s.invoiceNo,
            particulars:
              s.billType === 'credit-note'
                ? 'Sales Return / Credit Note'
                : `Sale Bill (${s.paymentMode})`,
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
            date: v.date,
            refNo: v.voucherNo,
            particulars: `Receipt · ${v.mode}${v.reference ? ` (${v.reference})` : ''}`,
            debit: 0,
            credit: v.amount,
          });
        });
    } else {
      db.purchases
        .filter((p) => p.partyId === activeParty.id)
        .forEach((p) => {
          rows.push({
            id: p.id,
            date: p.date,
            refNo: p.supplierBillNo,
            particulars: `Purchase (${p.entryNo}) · ${p.paymentMode}`,
            debit: p.paidAmount > 0 ? p.paidAmount : 0,
            credit: p.grandTotal,
          });
        });
      db.vouchers
        .filter((v) => v.partyId === activeParty.id && v.type === 'payment')
        .forEach((v) => {
          rows.push({
            id: v.id,
            date: v.date,
            refNo: v.voucherNo,
            particulars: `Payment · ${v.mode}${v.reference ? ` (${v.reference})` : ''}`,
            debit: v.amount,
            credit: 0,
          });
        });
    }

    const sorted = rows.sort((a, b) => a.date.localeCompare(b.date));
    let running = 0;
    return sorted.map((r) => {
      running =
        activeParty.type === 'customer'
          ? running + r.debit - r.credit
          : running + r.credit - r.debit;
      return { ...r, balance: running };
    });
  }, [activeParty, db.sales, db.purchases, db.vouchers]);

  const handleCreateParty = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pName.trim()) return;
    const now = new Date().toISOString();
    const party: Party = {
      id: generateId('pty'),
      name: pName.trim().toUpperCase(),
      type: pType,
      gstin: pGstin.trim().toUpperCase(),
      dlNo: pDlNo.trim().toUpperCase(),
      phone: pPhone.trim(),
      address: pAddress.trim(),
      stateCode: extractStateCodeFromGstin(pGstin),
      creditLimit: 100000,
      openingBalance: Number(pOpening) || 0,
      updatedAt: now,
    };
    onAddParty(party);
    setSelectedPartyId(party.id);
    setShowAddParty(false);
    setPName('');
    setPGstin('');
    setPDlNo('');
    setPPhone('');
    setPAddress('');
    setPOpening(0);
  };

  const handleCreateVoucher = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeParty || vAmount <= 0) return;
    const now = new Date().toISOString();
    const vType = activeParty.type === 'customer' ? 'receipt' : 'payment';
    const prefix = vType === 'receipt' ? 'RCPT/26-27/' : 'PAY/26-27/';
    const num =
      db.vouchers.filter((v) => v.type === vType).length + 1;
    onAddVoucher({
      id: generateId('vch'),
      voucherNo: `${prefix}${String(num).padStart(3, '0')}`,
      date: vDate,
      type: vType,
      partyId: activeParty.id,
      partyName: activeParty.name,
      amount: Number(vAmount),
      mode: vMode,
      reference: vRef.trim(),
      notes: vNotes.trim(),
      createdAt: now,
      updatedAt: now,
    });
    setShowVoucherModal(false);
    setVAmount(0);
    setVRef('');
    setVNotes('');
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-1">
          {[
            { id: 'all', label: `All (${db.parties.length})` },
            { id: 'customer', label: 'Customers' },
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
              placeholder="Search party, GSTIN, mobile..."
              className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-xs"
            />
          </div>
          <button
            type="button"
            onClick={() => setShowAddParty(true)}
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
                    <div className="truncate text-xs font-bold text-slate-900">{p.name}</div>
                    <div className="mt-0.5 text-[11px] text-slate-500">
                      {p.type === 'customer' ? 'Customer' : 'Supplier'} ·{' '}
                      <span className="font-mono">{p.gstin || 'Unregistered'}</span>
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
                <div>
                  <h3 className="text-base font-bold text-slate-900">{activeParty.name}</h3>
                  <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-500">
                    <span>GSTIN: <strong className="font-mono">{activeParty.gstin || 'N/A'}</strong></span>
                    <span>·</span>
                    <span>D.L.: <strong className="font-mono">{activeParty.dlNo || 'N/A'}</strong></span>
                    <span>·</span>
                    <span>Ph: <strong className="font-mono">{activeParty.phone || 'N/A'}</strong></span>
                  </div>
                  {activeParty.address && (
                    <div className="mt-1 text-xs text-slate-500">{activeParty.address}</div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setShowVoucherModal(true)}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#179642] px-4 py-2 text-xs font-semibold text-white hover:bg-[#137c36] whitespace-nowrap"
                >
                  <ReceiptText className="h-4 w-4" />
                  <span>
                    {activeParty.type === 'customer' ? 'Record Receipt' : 'Record Payment'}
                  </span>
                </button>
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
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {ledgerEntries.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                          No transactions recorded for this party yet.
                        </td>
                      </tr>
                    ) : (
                      ledgerEntries.map((row) => (
                        <tr key={row.id}>
                          <td className="px-4 py-2.5 font-mono text-slate-600 tabular-nums">
                            {row.date ? formatDateDisplay(row.date) : '-'}
                          </td>
                          <td className="px-4 py-2.5 font-mono font-semibold text-slate-800">
                            {row.refNo}
                          </td>
                          <td className="px-4 py-2.5 text-slate-700">{row.particulars}</td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                            {row.debit > 0 ? formatINR(row.debit) : '-'}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                            {row.credit > 0 ? formatINR(row.credit) : '-'}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono font-bold text-slate-900 tabular-nums">
                            {formatINR(row.balance)}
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

      {/* Add Party Modal */}
      {showAddParty && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4">
          <form
            onSubmit={handleCreateParty}
            className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-xl"
          >
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">Add Customer / Supplier</h3>
              <button
                type="button"
                onClick={() => setShowAddParty(false)}
                className="rounded p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Party Name *
                </label>
                <input
                  required
                  type="text"
                  value={pName}
                  onChange={(e) => setPName(e.target.value)}
                  placeholder="e.g. BALAJI MEDICALS"
                  className="min-h-[40px] w-full rounded-lg border border-slate-300 px-3 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">Account Type</label>
                <select
                  value={pType}
                  onChange={(e) => setPType(e.target.value as PartyType)}
                  className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
                >
                  <option value="customer">Customer (Debtor)</option>
                  <option value="supplier">Supplier (Creditor)</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">Mobile / Phone</label>
                <input
                  type="text"
                  value={pPhone}
                  onChange={(e) => setPPhone(e.target.value)}
                  className="min-h-[40px] w-full rounded-lg border border-slate-300 px-3 font-mono text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">GSTIN</label>
                <input
                  type="text"
                  value={pGstin}
                  onChange={(e) => setPGstin(e.target.value)}
                  placeholder="33..."
                  className="min-h-[40px] w-full rounded-lg border border-slate-300 px-3 font-mono text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">Drug Licence No.</label>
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
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Opening Balance (₹)
                </label>
                <input
                  type="number"
                  step="0.01"
                  value={pOpening}
                  onChange={(e) => setPOpening(Number(e.target.value))}
                  className="min-h-[40px] w-full rounded-lg border border-slate-300 px-3 font-mono text-sm"
                />
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAddParty(false)}
                className="min-h-[40px] rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="min-h-[40px] rounded-lg bg-[#0B2A63] px-4 py-2 text-xs font-semibold text-white"
              >
                Save Party
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Record Receipt / Payment Modal */}
      {showVoucherModal && activeParty && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4">
          <form
            onSubmit={handleCreateVoucher}
            className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl"
          >
            <h3 className="text-base font-bold text-slate-900">
              {activeParty.type === 'customer' ? 'Record Receipt' : 'Record Payment'} ·{' '}
              {activeParty.name}
            </h3>
            <div className="mt-4 space-y-3">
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
                  min={1}
                  step="0.01"
                  value={vAmount || ''}
                  onChange={(e) => setVAmount(Number(e.target.value))}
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
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowVoucherModal(false)}
                className="min-h-[40px] rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="min-h-[40px] rounded-lg bg-[#179642] px-4 py-2 text-xs font-semibold text-white"
              >
                Save Voucher
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
