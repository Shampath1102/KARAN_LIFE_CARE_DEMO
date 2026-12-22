import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, PackageX, Pencil, Plus, Search, Sparkles, Trash2, X } from 'lucide-react';
import {
  COMMON_PACK_SIZES,
  PHARMA_HSN_PRESETS,
  STANDARD_GST_SLABS,
  suggestPharmaHsn,
} from '../data/defaultData';
import { Batch, ErpDatabase, Item } from '../types/erp';
import {
  formatExpiryDisplay,
  formatINR,
  formatNumber,
  generateId,
  getBatchClosingStock,
  getExpiryStatus,
  getItemClosingStock,
  getItemFreeStock,
  getItemPurchasedStock,
  getItemSaleableStock,
} from '../utils/formatters';
import { ConfirmModal } from './ConfirmModal';

interface InventoryViewProps {
  db: ErpDatabase;
  onAddItem: (item: Item) => void;
  onUpdateItem: (item: Item) => void;
  onAddBatch: (itemId: string, batch: Batch) => void;
  onDeleteItem: (itemId: string) => void;
  onMarkDamaged?: (target: { itemId: string; batchId?: string; batchNo?: string }) => void;
}

export const InventoryView: React.FC<InventoryViewProps> = ({
  db,
  onAddItem,
  onUpdateItem,
  onAddBatch,
  onDeleteItem,
  onMarkDamaged,
}) => {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'low' | 'near-expiry' | 'expired'>('all');
  const [expandedId, setExpandedId] = useState<string | null>(db.items[0]?.id ?? null);

  // Add / Edit Item Modal
  const [showAddItem, setShowAddItem] = useState(false);
  const [editingItem, setEditingItem] = useState<Item | null>(null);
  const [newName, setNewName] = useState('');
  const [newCompany, setNewCompany] = useState('');
  const [newPacking, setNewPacking] = useState('1x10 Tab');
  const [newHsn, setNewHsn] = useState('30049099');
  const [newGst, setNewGst] = useState<0 | 5 | 12 | 18 | 28>(12);
  const [newRack, setNewRack] = useState('R-A1');
  const [newMinStock, setNewMinStock] = useState(50);
  // Optional initial batch
  const [initBatchNo, setInitBatchNo] = useState('');
  const [initExpiry, setInitExpiry] = useState('2028-06');
  const [initQty, setInitQty] = useState(100);
  const [initMrp, setInitMrp] = useState(100);
  const [initPtr, setInitPtr] = useState(72);
  const [initPurRate, setInitPurRate] = useState(65);

  // Add Batch Modal
  const [batchModalItem, setBatchModalItem] = useState<Item | null>(null);
  const [bNo, setBNo] = useState('');
  const [bExp, setBExp] = useState('2028-06');
  const [bQty, setBQty] = useState(50);
  const [bFree, setBFree] = useState(0);
  const [bMrp, setBMrp] = useState(100);
  const [bPtr, setBPtr] = useState(72);
  const [bPur, setBPur] = useState(65);

  const [pendingDelete, setPendingDelete] = useState<Item | null>(null);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return db.items.filter((itm) => {
      const matchesQuery =
        !q ||
        itm.name.toLowerCase().includes(q) ||
        itm.company.toLowerCase().includes(q) ||
        itm.hsn.toLowerCase().includes(q) ||
        itm.rackLocation.toLowerCase().includes(q) ||
        itm.batches.some((b) => b.batchNo.toLowerCase().includes(q));

      if (!matchesQuery) return false;
      if (filter === 'low') {
        const threshold =
          db.lowStockConfig?.mode === 'custom'
            ? db.lowStockConfig.customThreshold
            : itm.minStock;
        return getItemSaleableStock(itm) < threshold;
      }
      if (filter === 'near-expiry')
        return itm.batches.some((b) => b.qty > 0 && getExpiryStatus(b.expiry) === 'near-expiry');
      if (filter === 'expired')
        return itm.batches.some((b) => b.qty > 0 && getExpiryStatus(b.expiry) === 'expired');
      return true;
    });
  }, [db.items, db.lowStockConfig, search, filter]);

  const openCreateItemModal = () => {
    setEditingItem(null);
    setNewName('');
    setNewCompany('');
    setNewPacking('1*10 Tab');
    setNewHsn('30049099');
    setNewGst(12);
    setNewRack('R-A1');
    setNewMinStock(50);
    setInitBatchNo('');
    setShowAddItem(true);
  };

  const openEditItemModal = (itm: Item) => {
    setEditingItem(itm);
    setNewName(itm.name);
    setNewCompany(itm.company);
    setNewPacking(itm.packing);
    setNewHsn(itm.hsn);
    setNewGst(itm.gstRate);
    setNewRack(itm.rackLocation);
    setNewMinStock(itm.minStock);
    setShowAddItem(true);
  };

  const handleCreateItem = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    const now = new Date().toISOString();

    if (editingItem) {
      onUpdateItem({
        ...editingItem,
        name: newName.trim().toUpperCase(),
        company: newCompany.trim() || 'Generic',
        packing: newPacking.trim() || '1*10 Tab',
        hsn: newHsn.trim().toUpperCase() || '30049099',
        gstRate: newGst,
        rackLocation: newRack.trim().toUpperCase() || 'R-A1',
        minStock: Math.max(0, Number(newMinStock) || 0),
        updatedAt: now,
      });
      setShowAddItem(false);
      setEditingItem(null);
      return;
    }

    const itemId = generateId('itm');
    const batches: Batch[] = initBatchNo.trim()
      ? [
          {
            id: generateId('bat'),
            itemId,
            batchNo: initBatchNo.trim().toUpperCase(),
            expiry: initExpiry,
            qty: Number(initQty) || 0,
            freeQty: 0,
            mrp: Number(initMrp) || 0,
            ptr: Number(initPtr) || 0,
            pts: +(Number(initPtr) * 0.9).toFixed(2),
            purchaseRate: Number(initPurRate) || 0,
            updatedAt: now,
          },
        ]
      : [];

    onAddItem({
      id: itemId,
      name: newName.trim().toUpperCase(),
      company: newCompany.trim() || 'Generic',
      packing: newPacking.trim() || '1x10',
      hsn: newHsn.trim() || '30049099',
      gstRate: newGst,
      rackLocation: newRack.trim() || 'R-A1',
      minStock: Number(newMinStock) || 0,
      batches,
      updatedAt: now,
    });

    setShowAddItem(false);
    setNewName('');
    setNewCompany('');
    setInitBatchNo('');
    setExpandedId(itemId);
  };

  const handleCreateBatch = (e: React.FormEvent) => {
    e.preventDefault();
    if (!batchModalItem || !bNo.trim()) return;
    const now = new Date().toISOString();
    onAddBatch(batchModalItem.id, {
      id: generateId('bat'),
      itemId: batchModalItem.id,
      batchNo: bNo.trim().toUpperCase(),
      expiry: bExp,
      qty: Number(bQty) || 0,
      freeQty: Number(bFree) || 0,
      mrp: Number(bMrp) || 0,
      ptr: Number(bPtr) || 0,
      pts: +(Number(bPtr) * 0.9).toFixed(2),
      purchaseRate: Number(bPur) || 0,
      updatedAt: now,
    });
    setBatchModalItem(null);
    setBNo('');
  };

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="flex flex-col justify-between gap-3 md:flex-row md:items-center">
        <div className="inline-flex flex-wrap rounded-lg border border-slate-200 bg-slate-100 p-1">
          {[
            { id: 'all', label: `All Items (${db.items.length})` },
            { id: 'low', label: 'Low Stock' },
            { id: 'near-expiry', label: 'Near Expiry (≤90d)' },
            { id: 'expired', label: 'Expired' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id as typeof filter)}
              className={`min-h-[36px] rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                filter === tab.id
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
              placeholder="Search name, company, batch..."
              className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-xs focus:border-[#0B2A63] focus:outline-none"
            />
          </div>
          <button
            type="button"
            onClick={openCreateItemModal}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#0B2A63] px-4 py-2 text-xs font-semibold text-white hover:bg-[#08204c] whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            <span>Add Medicine</span>
          </button>
        </div>
      </div>

      {/* Product & Batch Master Table */}
      <div className="rounded-xl border border-slate-200 bg-white">
        {filteredItems.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            No products match the current filter.
          </div>
        ) : (
          <div className="divide-y divide-slate-200">
            {filteredItems.map((itm) => {
              const purchasedQty = getItemPurchasedStock(itm);
              const freeQty = getItemFreeStock(itm);
              const closingStock = getItemClosingStock(itm);
              const activeThreshold =
                db.lowStockConfig?.mode === 'custom'
                  ? db.lowStockConfig.customThreshold
                  : itm.minStock;
              const isLow = closingStock < activeThreshold;
              const expanded = expandedId === itm.id;
              return (
                <div key={itm.id}>
                  <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 hover:bg-slate-50">
                    <button
                      type="button"
                      onClick={() => setExpandedId(expanded ? null : itm.id)}
                      className="flex min-w-0 flex-1 items-center gap-3 text-left"
                    >
                      {expanded ? (
                        <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
                      ) : (
                        <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
                      )}
                      <div className="min-w-0">
                        <div className="truncate text-sm font-bold text-slate-900">
                          {itm.name}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
                          <span>{itm.company}</span>
                          <span>·</span>
                          <span>{itm.packing}</span>
                          <span>·</span>
                          <span className="font-mono">HSN {itm.hsn}</span>
                          <span>·</span>
                          <span className="font-mono">GST {itm.gstRate}%</span>
                          <span>·</span>
                          <span className="font-mono">Rack {itm.rackLocation}</span>
                        </div>
                      </div>
                    </button>

                    <div className="flex items-center gap-4 shrink-0">
                      <div className="text-right">
                        <div
                          className={`font-mono text-sm font-bold tabular-nums ${
                            isLow ? 'text-amber-700' : 'text-[#179642]'
                          }`}
                        >
                          {closingStock} Closing Stock
                        </div>
                        <div className="font-mono text-[11px] text-slate-500 tabular-nums">
                          {purchasedQty} Pur + {freeQty} Free = {closingStock} · {itm.batches.length} batch(es)
                          {isLow ? ' · Low Stock' : ''}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => openEditItemModal(itm)}
                        className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                        aria-label={`Edit ${itm.name}`}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        <span>Edit</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setBatchModalItem(itm);
                          const refB = itm.batches[0];
                          if (refB) {
                            setBMrp(refB.mrp);
                            setBPtr(refB.ptr);
                            setBPur(refB.purchaseRate);
                          }
                        }}
                        className="min-h-[34px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                      >
                        + Batch
                      </button>
                      {onMarkDamaged && (
                        <button
                          type="button"
                          disabled={closingStock <= 0}
                          onClick={() => onMarkDamaged({ itemId: itm.id })}
                          className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-orange-300 bg-orange-50 px-2.5 py-1.5 text-xs font-semibold text-orange-800 hover:bg-orange-100 disabled:opacity-40 whitespace-nowrap"
                          title="Mark damaged, expired, or short-expiry stock"
                        >
                          <PackageX className="h-3.5 w-3.5" />
                          <span>Damaged</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setPendingDelete(itm)}
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                        aria-label="Delete item"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  {expanded && (
                    <div className="border-t border-slate-100 bg-slate-50/60 px-4 py-3">
                      {itm.batches.length === 0 ? (
                        <div className="text-xs text-slate-500">
                          No batches recorded for this item yet. Click <strong>+ Batch</strong> to add stock.
                        </div>
                      ) : (
                        <div className="overflow-x-auto">
                          <table className="w-full text-left text-xs">
                            <thead>
                              <tr className="border-b border-slate-200 text-slate-500">
                                <th className="py-1.5 pr-3 font-semibold">Batch No</th>
                                <th className="py-1.5 pr-3 font-semibold">Expiry</th>
                                <th className="py-1.5 pr-3 font-semibold">Status</th>
                                <th className="py-1.5 px-3 text-right font-semibold">Purchased</th>
                                <th className="py-1.5 px-3 text-right font-semibold">Free</th>
                                <th className="py-1.5 px-3 text-right font-semibold text-[#0B2A63]">
                                  Closing Stock
                                </th>
                                <th className="py-1.5 px-3 text-right font-semibold">Pur. Rate</th>
                                <th className="py-1.5 px-3 text-right font-semibold">PTR</th>
                                <th className="py-1.5 px-3 text-right font-semibold">MRP</th>
                                <th className="py-1.5 px-3 text-right font-semibold">Value (PTR)</th>
                                {onMarkDamaged && (
                                  <th className="py-1.5 pl-3 text-right font-semibold">Action</th>
                                )}
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-200/70">
                              {itm.batches.map((b) => {
                                const status = getExpiryStatus(b.expiry);
                                const closing = getBatchClosingStock(b);
                                return (
                                  <tr key={b.id}>
                                    <td className="py-2 pr-3 font-mono font-semibold text-slate-900">
                                      {b.batchNo}
                                    </td>
                                    <td className="py-2 pr-3 font-mono">
                                      {formatExpiryDisplay(b.expiry)}
                                    </td>
                                    <td className="py-2 pr-3">
                                      <span
                                        className={`font-semibold ${
                                          status === 'expired'
                                            ? 'text-red-600'
                                            : status === 'near-expiry'
                                            ? 'text-amber-700'
                                            : 'text-[#179642]'
                                        }`}
                                      >
                                        {status === 'expired'
                                          ? 'Expired'
                                          : status === 'near-expiry'
                                          ? 'Near Expiry'
                                          : 'Active'}
                                      </span>
                                    </td>
                                    <td className="py-2 px-3 text-right font-mono tabular-nums">
                                      {b.qty}
                                    </td>
                                    <td className="py-2 px-3 text-right font-mono text-slate-600 tabular-nums">
                                      {b.freeQty}
                                    </td>
                                    <td className="py-2 px-3 text-right font-mono font-bold text-[#0B2A63] tabular-nums">
                                      {closing}
                                    </td>
                                    <td className="py-2 px-3 text-right font-mono tabular-nums">
                                      {formatNumber(b.purchaseRate)}
                                    </td>
                                    <td className="py-2 px-3 text-right font-mono tabular-nums">
                                      {formatNumber(b.ptr)}
                                    </td>
                                    <td className="py-2 px-3 text-right font-mono tabular-nums">
                                      {formatNumber(b.mrp)}
                                    </td>
                                    <td className="py-2 pl-3 text-right font-mono font-semibold tabular-nums">
                                      {formatINR(b.qty * b.ptr)}
                                    </td>
                                    {onMarkDamaged && (
                                      <td className="py-2 pl-3 text-right whitespace-nowrap">
                                        <button
                                          type="button"
                                          disabled={closing <= 0}
                                          onClick={() =>
                                            onMarkDamaged({
                                              itemId: itm.id,
                                              batchId: b.id,
                                              batchNo: b.batchNo,
                                            })
                                          }
                                          className="inline-flex min-h-[28px] items-center gap-1 rounded border border-orange-300 bg-orange-50 px-2 py-1 text-[11px] font-semibold text-orange-800 hover:bg-orange-100 disabled:opacity-40"
                                        >
                                          <PackageX className="h-3 w-3" />
                                          <span>Mark Damaged</span>
                                        </button>
                                      </td>
                                    )}
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Add Medicine Modal */}
      {showAddItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4">
          <form
            onSubmit={handleCreateItem}
            className="w-full max-w-xl rounded-xl border border-slate-200 bg-white p-6 shadow-xl"
          >
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                {editingItem ? 'Modify Medicine in Master' : 'Add Medicine to Master'}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setShowAddItem(false);
                  setEditingItem(null);
                }}
                className="rounded p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Product Name *
                </label>
                <input
                  required
                  type="text"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="e.g. CROCIN ADVANCE 500MG TAB"
                  className="min-h-[40px] w-full rounded-lg border border-slate-300 px-3 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Company / Mfg
                </label>
                <input
                  type="text"
                  value={newCompany}
                  onChange={(e) => setNewCompany(e.target.value)}
                  placeholder="e.g. GSK / Cipla"
                  className="min-h-[40px] w-full rounded-lg border border-slate-300 px-3 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Packing (Select or Type)
                </label>
                <input
                  type="text"
                  list="common-pack-sizes"
                  value={newPacking}
                  onChange={(e) => setNewPacking(e.target.value)}
                  className="min-h-[40px] w-full rounded-lg border border-slate-300 px-3 text-sm"
                />
                <datalist id="common-pack-sizes">
                  {COMMON_PACK_SIZES.map((sz) => (
                    <option key={sz} value={sz} />
                  ))}
                </datalist>
              </div>
              <div>
                <div className="mb-1 flex items-center justify-between">
                  <label className="text-xs font-semibold text-slate-600">HSN Code</label>
                  <button
                    type="button"
                    onClick={() => {
                      const s = suggestPharmaHsn(newName, newPacking);
                      setNewHsn(s.code);
                      setNewGst(s.defaultGst);
                    }}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#179642] hover:underline"
                  >
                    <Sparkles className="h-3 w-3" />
                    <span>Auto HSN</span>
                  </button>
                </div>
                <input
                  type="text"
                  list="pharma-hsn-list"
                  value={newHsn}
                  onChange={(e) => setNewHsn(e.target.value)}
                  className="min-h-[40px] w-full rounded-lg border border-slate-300 px-3 font-mono text-sm"
                />
                <datalist id="pharma-hsn-list">
                  {PHARMA_HSN_PRESETS.map((p) => (
                    <option key={p.code} value={p.code}>
                      {p.label}
                    </option>
                  ))}
                </datalist>
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1.5 block text-xs font-semibold text-slate-600">
                  GST % Slab
                </label>
                <div className="flex flex-wrap gap-2">
                  {STANDARD_GST_SLABS.map((slab) => (
                    <button
                      key={slab}
                      type="button"
                      onClick={() => setNewGst(slab)}
                      className={`min-h-[38px] min-w-[54px] rounded-lg border px-3 font-mono text-xs font-bold ${
                        newGst === slab
                          ? 'border-[#0B2A63] bg-[#0B2A63] text-white'
                          : 'border-slate-300 bg-white text-slate-700'
                      }`}
                    >
                      {slab}%
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Rack Location
                </label>
                <input
                  type="text"
                  value={newRack}
                  onChange={(e) => setNewRack(e.target.value)}
                  className="min-h-[40px] w-full rounded-lg border border-slate-300 px-3 font-mono text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Min Stock Alert
                </label>
                <input
                  type="number"
                  value={newMinStock}
                  onChange={(e) => setNewMinStock(Number(e.target.value))}
                  className="min-h-[40px] w-full rounded-lg border border-slate-300 px-3 font-mono text-sm"
                />
              </div>
            </div>

            {!editingItem && (
              <div className="mt-4 border-t border-slate-200 pt-4">
                <div className="mb-2 text-xs font-bold text-slate-700">
                  Opening Batch (Optional)
                </div>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  <input
                    type="text"
                    value={initBatchNo}
                    onChange={(e) => setInitBatchNo(e.target.value)}
                    placeholder="Batch No"
                    className="min-h-[38px] rounded-lg border border-slate-300 px-2.5 font-mono text-xs"
                  />
                  <input
                    type="month"
                    value={initExpiry}
                    onChange={(e) => setInitExpiry(e.target.value)}
                    className="min-h-[38px] rounded-lg border border-slate-300 px-2.5 font-mono text-xs"
                  />
                  <input
                    type="number"
                    value={initQty}
                    onChange={(e) => setInitQty(Number(e.target.value))}
                    placeholder="Qty"
                    className="min-h-[38px] rounded-lg border border-slate-300 px-2.5 font-mono text-xs"
                  />
                  <input
                    type="number"
                    step="0.01"
                    value={initPurRate}
                    onChange={(e) => setInitPurRate(Number(e.target.value))}
                    placeholder="Pur Rate"
                    className="min-h-[38px] rounded-lg border border-slate-300 px-2.5 font-mono text-xs"
                  />
                  <input
                    type="number"
                    step="0.01"
                    value={initPtr}
                    onChange={(e) => setInitPtr(Number(e.target.value))}
                    placeholder="PTR"
                    className="min-h-[38px] rounded-lg border border-slate-300 px-2.5 font-mono text-xs"
                  />
                  <input
                    type="number"
                    step="0.01"
                    value={initMrp}
                    onChange={(e) => setInitMrp(Number(e.target.value))}
                    placeholder="MRP"
                    className="min-h-[38px] rounded-lg border border-slate-300 px-2.5 font-mono text-xs"
                  />
                </div>
              </div>
            )}

            <div className="mt-5 flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setShowAddItem(false);
                  setEditingItem(null);
                }}
                className="min-h-[40px] rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="min-h-[40px] rounded-lg bg-[#0B2A63] px-4 py-2 text-xs font-semibold text-white"
              >
                {editingItem ? 'Update Product' : 'Save Product'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Add Batch Modal */}
      {batchModalItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4">
          <form
            onSubmit={handleCreateBatch}
            className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl"
          >
            <h3 className="text-base font-bold text-slate-900">
              Add Batch · {batchModalItem.name}
            </h3>
            <div className="mt-4 grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">Batch No *</label>
                <input
                  required
                  type="text"
                  value={bNo}
                  onChange={(e) => setBNo(e.target.value)}
                  className="min-h-[40px] w-full rounded-lg border border-slate-300 px-3 font-mono text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">Expiry *</label>
                <input
                  required
                  type="month"
                  value={bExp}
                  onChange={(e) => setBExp(e.target.value)}
                  className="min-h-[40px] w-full rounded-lg border border-slate-300 px-3 font-mono text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">Stock Qty</label>
                <input
                  type="number"
                  value={bQty}
                  onChange={(e) => setBQty(Number(e.target.value))}
                  className="min-h-[40px] w-full rounded-lg border border-slate-300 px-3 font-mono text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">Free Qty</label>
                <input
                  type="number"
                  value={bFree}
                  onChange={(e) => setBFree(Number(e.target.value))}
                  className="min-h-[40px] w-full rounded-lg border border-slate-300 px-3 font-mono text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">Pur. Rate</label>
                <input
                  type="number"
                  step="0.01"
                  value={bPur}
                  onChange={(e) => setBPur(Number(e.target.value))}
                  className="min-h-[40px] w-full rounded-lg border border-slate-300 px-3 font-mono text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">PTR</label>
                <input
                  type="number"
                  step="0.01"
                  value={bPtr}
                  onChange={(e) => setBPtr(Number(e.target.value))}
                  className="min-h-[40px] w-full rounded-lg border border-slate-300 px-3 font-mono text-sm"
                />
              </div>
              <div className="col-span-2">
                <label className="mb-1 block text-xs font-semibold text-slate-600">MRP</label>
                <input
                  type="number"
                  step="0.01"
                  value={bMrp}
                  onChange={(e) => setBMrp(Number(e.target.value))}
                  className="min-h-[40px] w-full rounded-lg border border-slate-300 px-3 font-mono text-sm"
                />
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setBatchModalItem(null)}
                className="min-h-[40px] rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="min-h-[40px] rounded-lg bg-[#0B2A63] px-4 py-2 text-xs font-semibold text-white"
              >
                Save Batch
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmModal
        open={Boolean(pendingDelete)}
        title={`Delete ${pendingDelete?.name ?? ''}?`}
        description="This removes the medicine and its batch entries from active inventory."
        confirmLabel="Delete Medicine"
        tone="danger"
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => {
          if (pendingDelete) onDeleteItem(pendingDelete.id);
          setPendingDelete(null);
        }}
      />
    </div>
  );
};
