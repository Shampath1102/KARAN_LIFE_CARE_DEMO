import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Download,
  FileSpreadsheet,
  FileText,
  PackageX,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  downloadSingleWriteOffVoucherPdf,
  downloadWriteOffActivityPdf,
  getWriteOffActionLabel,
  getWriteOffReasonLabel,
} from '../services/writeOffPdfExport';
import {
  Batch,
  ErpDatabase,
  Item,
  StockWriteOff,
  WriteOffReason,
} from '../types/erp';
import {
  downloadCsvFile,
  formatDateDisplay,
  formatExpiryDisplay,
  formatINR,
  formatNumber,
  getBatchClosingStock,
  getExpiryStatus,
  getItemClosingStock,
  getTodayIso,
} from '../utils/formatters';
import { ConfirmModal } from './ConfirmModal';

export interface WriteOffDraftTarget {
  itemId: string;
  batchId?: string;
  batchNo?: string;
  reason?: WriteOffReason;
  key: number;
}

interface ExpiryDamagedViewProps {
  db: ErpDatabase;
  initialTarget?: WriteOffDraftTarget | null;
  onConsumeInitialTarget?: () => void;
  onWriteOffBatchQty: (payload: {
    itemId: string;
    batchId: string;
    date: string;
    reason: WriteOffReason;
    qtyToRemove: number;
    freeQtyToRemove: number;
    removeBatchIfZero: boolean;
    notes: string;
  }) => StockWriteOff | null;
  onDeleteBatchWriteOff: (payload: {
    itemId: string;
    batchId: string;
    date: string;
    reason: WriteOffReason;
    notes: string;
  }) => StockWriteOff | null;
  onDeleteProductWriteOff: (payload: {
    itemId: string;
    date: string;
    reason: WriteOffReason;
    notes: string;
  }) => StockWriteOff[];
  onUpdateWriteOff: (payload: {
    id: string;
    date: string;
    reason: WriteOffReason;
    qtyWrittenOff: number;
    freeQtyWrittenOff: number;
    notes: string;
  }) => StockWriteOff | null;
  onReverseWriteOff: (writeOffId: string) => boolean;
}

type MainTab = 'stock' | 'history';
type StockFilter = 'all' | 'expired' | 'short-expiry' | 'active' | 'zero';

type WriteOffModalState =
  | { kind: 'qty'; item: Item; batch: Batch }
  | { kind: 'quick'; itemId: string; batchId: string }
  | { kind: 'delete-batch'; item: Item; batch: Batch }
  | { kind: 'delete-product'; item: Item }
  | { kind: 'edit-log'; entry: StockWriteOff }
  | null;

const REASON_OPTIONS: Array<{ value: WriteOffReason; label: string }> = [
  { value: 'expired', label: 'Expired' },
  { value: 'short-expiry', label: 'Short Expiry (≤ 90 Days)' },
  { value: 'damaged', label: 'Damaged / Breakage' },
  { value: 'other', label: 'Other Write-Off' },
];

export const ExpiryDamagedView: React.FC<ExpiryDamagedViewProps> = ({
  db,
  initialTarget,
  onConsumeInitialTarget,
  onWriteOffBatchQty,
  onDeleteBatchWriteOff,
  onDeleteProductWriteOff,
  onUpdateWriteOff,
  onReverseWriteOff,
}) => {
  const today = getTodayIso();
  const writeOffs = useMemo(
    () =>
      [...(db.writeOffs || [])].sort(
        (a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)
      ),
    [db.writeOffs]
  );

  const [activeTab, setActiveTab] = useState<MainTab>('stock');
  const [stockFilter, setStockFilter] = useState<StockFilter>('all');
  const [stockSearch, setStockSearch] = useState('');
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});

  // History log filters
  const [logFromDate, setLogFromDate] = useState('');
  const [logToDate, setLogToDate] = useState('');
  const [logReasonFilter, setLogReasonFilter] = useState<'all' | WriteOffReason>('all');
  const [logActionFilter, setLogActionFilter] = useState<'all' | StockWriteOff['actionType']>('all');
  const [logSearch, setLogSearch] = useState('');

  // Modal state
  const [modal, setModal] = useState<WriteOffModalState>(null);
  const [mDate, setMDate] = useState(today);
  const [mReason, setMReason] = useState<WriteOffReason>('expired');
  const [mQtyStr, setMQtyStr] = useState('0');
  const [mFreeStr, setMFreeStr] = useState('0');
  const [mRemoveIfZero, setMRemoveIfZero] = useState(false);
  const [mNotes, setMNotes] = useState('');
  const [mAutoPdf, setMAutoPdf] = useState(true);
  const [mError, setMError] = useState('');

  // Post-activity banner
  const [lastActivityEntries, setLastActivityEntries] = useState<StockWriteOff[]>([]);
  const [lastActivityMsg, setLastActivityMsg] = useState('');

  // Reverse confirmation
  const [pendingReverse, setPendingReverse] = useState<StockWriteOff | null>(null);

  // Stock summary metrics
  const stockMetrics = useMemo(() => {
    let expiredBatches = 0;
    let expiredUnits = 0;
    let expiredPtrVal = 0;
    let shortBatches = 0;
    let shortUnits = 0;
    let shortPtrVal = 0;

    for (const itm of db.items) {
      for (const b of itm.batches) {
        const units = getBatchClosingStock(b);
        if (units <= 0) continue;
        const status = getExpiryStatus(b.expiry);
        if (status === 'expired') {
          expiredBatches += 1;
          expiredUnits += units;
          expiredPtrVal += (Number(b.qty) || 0) * (Number(b.ptr) || 0);
        } else if (status === 'near-expiry') {
          shortBatches += 1;
          shortUnits += units;
          shortPtrVal += (Number(b.qty) || 0) * (Number(b.ptr) || 0);
        }
      }
    }

    const totalWrittenOffUnits = writeOffs.reduce((s, w) => s + (Number(w.totalQtyWrittenOff) || 0), 0);
    const totalLossPur = writeOffs.reduce((s, w) => s + (Number(w.lossPurchaseValue) || 0), 0);
    const totalLossPtr = writeOffs.reduce((s, w) => s + (Number(w.lossPtrValue) || 0), 0);

    return {
      expiredBatches,
      expiredUnits,
      expiredPtrVal: +expiredPtrVal.toFixed(2),
      shortBatches,
      shortUnits,
      shortPtrVal: +shortPtrVal.toFixed(2),
      totalWrittenOffUnits,
      totalLossPur: +totalLossPur.toFixed(2),
      totalLossPtr: +totalLossPtr.toFixed(2),
    };
  }, [db.items, writeOffs]);

  const filteredItems = useMemo(() => {
    const q = stockSearch.trim().toLowerCase();
    return [...db.items]
      .sort((a, b) => a.name.localeCompare(b.name))
      .filter((itm) => {
        const matchesSearch =
          !q ||
          itm.name.toLowerCase().includes(q) ||
          itm.company.toLowerCase().includes(q) ||
          itm.hsn.toLowerCase().includes(q) ||
          itm.rackLocation.toLowerCase().includes(q) ||
          itm.batches.some((b) => b.batchNo.toLowerCase().includes(q));
        if (!matchesSearch) return false;

        if (stockFilter === 'expired') {
          return itm.batches.some(
            (b) => getBatchClosingStock(b) > 0 && getExpiryStatus(b.expiry) === 'expired'
          );
        }
        if (stockFilter === 'short-expiry') {
          return itm.batches.some(
            (b) => getBatchClosingStock(b) > 0 && getExpiryStatus(b.expiry) === 'near-expiry'
          );
        }
        if (stockFilter === 'active') {
          return itm.batches.some(
            (b) => getBatchClosingStock(b) > 0 && getExpiryStatus(b.expiry) === 'ok'
          );
        }
        if (stockFilter === 'zero') {
          return getItemClosingStock(itm) === 0;
        }
        return true;
      });
  }, [db.items, stockSearch, stockFilter]);

  const filteredLogs = useMemo(() => {
    const q = logSearch.trim().toLowerCase();
    return writeOffs.filter((w) => {
      if (logFromDate && w.date < logFromDate) return false;
      if (logToDate && w.date > logToDate) return false;
      if (logReasonFilter !== 'all' && w.reason !== logReasonFilter) return false;
      if (logActionFilter !== 'all' && w.actionType !== logActionFilter) return false;
      if (q) {
        const hit =
          w.refNo.toLowerCase().includes(q) ||
          w.itemName.toLowerCase().includes(q) ||
          w.batchNo.toLowerCase().includes(q) ||
          w.company.toLowerCase().includes(q) ||
          (w.notes || '').toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [writeOffs, logFromDate, logToDate, logReasonFilter, logActionFilter, logSearch]);

  const filteredLogTotals = useMemo(() => {
    return filteredLogs.reduce(
      (acc, w) => {
        acc.units += w.totalQtyWrittenOff;
        acc.purQty += w.qtyWrittenOff;
        acc.freeQty += w.freeQtyWrittenOff;
        acc.lossPur = +(acc.lossPur + w.lossPurchaseValue).toFixed(2);
        acc.lossPtr = +(acc.lossPtr + w.lossPtrValue).toFixed(2);
        acc.lossMrp = +(acc.lossMrp + w.lossMrpValue).toFixed(2);
        return acc;
      },
      { units: 0, purQty: 0, freeQty: 0, lossPur: 0, lossPtr: 0, lossMrp: 0 }
    );
  }, [filteredLogs]);

  const suggestReasonForBatch = (batch: Batch): WriteOffReason => {
    const st = getExpiryStatus(batch.expiry);
    if (st === 'expired') return 'expired';
    if (st === 'near-expiry') return 'short-expiry';
    return 'damaged';
  };

  const suggestReasonForItem = (item: Item): WriteOffReason => {
    if (item.batches.some((b) => getBatchClosingStock(b) > 0 && getExpiryStatus(b.expiry) === 'expired')) {
      return 'expired';
    }
    if (item.batches.some((b) => getBatchClosingStock(b) > 0 && getExpiryStatus(b.expiry) === 'near-expiry')) {
      return 'short-expiry';
    }
    return 'damaged';
  };

  const openQtyModal = (item: Item, batch: Batch, forcedReason?: WriteOffReason) => {
    setModal({ kind: 'qty', item, batch });
    setMDate(today);
    setMReason(forcedReason ?? suggestReasonForBatch(batch));
    setMQtyStr(String(Math.min(1, Math.max(0, batch.qty))));
    setMFreeStr('0');
    setMRemoveIfZero(false);
    setMNotes('');
    setMAutoPdf(true);
    setMError('');
  };

  const openQuickDamagedModal = (preferredItem?: Item, forcedReason: WriteOffReason = 'damaged') => {
    const itemsWithStock = [...db.items]
      .sort((a, b) => a.name.localeCompare(b.name))
      .filter((i) => i.batches.some((b) => getBatchClosingStock(b) > 0));
    const chosenItem =
      preferredItem ?? itemsWithStock[0] ?? [...db.items].sort((a, b) => a.name.localeCompare(b.name))[0];
    if (!chosenItem) return;

    const chosenBatch =
      chosenItem.batches.find((b) => getBatchClosingStock(b) > 0) ?? chosenItem.batches[0];

    setModal({
      kind: 'quick',
      itemId: chosenItem.id,
      batchId: chosenBatch?.id ?? '',
    });
    setMDate(today);
    setMReason(forcedReason);
    setMQtyStr(chosenBatch && chosenBatch.qty > 0 ? '1' : '0');
    setMFreeStr('0');
    setMRemoveIfZero(false);
    setMNotes('');
    setMAutoPdf(true);
    setMError('');
  };

  const openMarkDamagedForItem = (item: Item) => {
    const activeBatches = item.batches.filter((b) => getBatchClosingStock(b) > 0);
    if (activeBatches.length === 1) {
      openQtyModal(item, activeBatches[0], 'damaged');
      return;
    }
    openQuickDamagedModal(item, 'damaged');
  };

  // Handle deep-link from Inventory / Purchase Bill / Purchase Register
  useEffect(() => {
    if (!initialTarget) return;
    const item = db.items.find((i) => i.id === initialTarget.itemId);
    if (item) {
      setActiveTab('stock');
      setStockFilter('all');
      setExpandedIds((prev) => ({ ...prev, [item.id]: true }));
      const targetBatchKey = (initialTarget.batchNo || '').trim().toUpperCase();
      const matchedBatch =
        (initialTarget.batchId && item.batches.find((b) => b.id === initialTarget.batchId)) ||
        (targetBatchKey &&
          item.batches.find((b) => b.batchNo.trim().toUpperCase() === targetBatchKey)) ||
        item.batches.find((b) => getBatchClosingStock(b) > 0) ||
        item.batches[0];

      const reason: WriteOffReason = initialTarget.reason ?? 'damaged';
      if (matchedBatch) {
        setModal({ kind: 'qty', item, batch: matchedBatch });
        setMDate(today);
        setMReason(reason);
        setMQtyStr(matchedBatch.qty > 0 ? '1' : '0');
        setMFreeStr('0');
        setMRemoveIfZero(false);
        setMNotes('');
        setMAutoPdf(true);
        setMError('');
      } else {
        openQuickDamagedModal(item, reason);
      }
    }
    onConsumeInitialTarget?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialTarget?.key]);

  const openDeleteBatchModal = (item: Item, batch: Batch) => {
    setModal({ kind: 'delete-batch', item, batch });
    setMDate(today);
    setMReason(suggestReasonForBatch(batch));
    setMQtyStr(String(Math.max(0, batch.qty)));
    setMFreeStr(String(Math.max(0, batch.freeQty)));
    setMNotes('');
    setMAutoPdf(true);
    setMError('');
  };

  const openDeleteProductModal = (item: Item) => {
    setModal({ kind: 'delete-product', item });
    setMDate(today);
    setMReason(suggestReasonForItem(item));
    setMNotes('');
    setMAutoPdf(true);
    setMError('');
  };

  const openEditLogModal = (entry: StockWriteOff) => {
    setModal({ kind: 'edit-log', entry });
    setMDate(entry.date);
    setMReason(entry.reason);
    setMQtyStr(String(entry.qtyWrittenOff));
    setMFreeStr(String(entry.freeQtyWrittenOff));
    setMNotes(entry.notes || '');
    setMAutoPdf(false);
    setMError('');
  };

  const handleConfirmModal = (e: React.FormEvent) => {
    e.preventDefault();
    if (!modal) return;
    setMError('');

    if (modal.kind === 'qty' || modal.kind === 'quick') {
      const targetItem =
        modal.kind === 'qty'
          ? modal.item
          : db.items.find((i) => i.id === modal.itemId);
      const targetBatch =
        modal.kind === 'qty'
          ? modal.batch
          : targetItem?.batches.find((b) => b.id === modal.batchId);

      if (!targetItem || !targetBatch) {
        setMError('Please select a valid product and batch with available stock.');
        return;
      }

      const qtyToRemove = Math.max(0, Math.floor(Number(mQtyStr) || 0));
      const freeQtyToRemove = Math.max(0, Math.floor(Number(mFreeStr) || 0));
      if (qtyToRemove + freeQtyToRemove <= 0) {
        setMError('Enter a quantity greater than 0 to write off.');
        return;
      }
      if (qtyToRemove > targetBatch.qty) {
        setMError(`Cannot remove more than available Purchased Qty (${targetBatch.qty}).`);
        return;
      }
      if (freeQtyToRemove > targetBatch.freeQty) {
        setMError(`Cannot remove more than available Free Qty (${targetBatch.freeQty}).`);
        return;
      }

      const created = onWriteOffBatchQty({
        itemId: targetItem.id,
        batchId: targetBatch.id,
        date: mDate,
        reason: mReason,
        qtyToRemove,
        freeQtyToRemove,
        removeBatchIfZero: mRemoveIfZero,
        notes: mNotes.trim(),
      });

      if (created) {
        setLastActivityEntries([created]);
        setLastActivityMsg(
          `Marked ${created.totalQtyWrittenOff} unit(s) of ${created.itemName} (Batch ${created.batchNo}) as ${getWriteOffReasonLabel(created.reason)}. Remaining: ${
            created.remainingQty + created.remainingFreeQty
          }. Updated across Inventory, Closing Stock & Master Stock Book.`
        );
        if (mAutoPdf) {
          downloadSingleWriteOffVoucherPdf([created], db.company);
        }
      }
      setModal(null);
      return;
    }

    if (modal.kind === 'delete-batch') {
      const created = onDeleteBatchWriteOff({
        itemId: modal.item.id,
        batchId: modal.batch.id,
        date: mDate,
        reason: mReason,
        notes: mNotes.trim(),
      });
      if (created) {
        setLastActivityEntries([created]);
        setLastActivityMsg(
          `Deleted batch ${created.batchNo} from ${created.itemName} (${created.totalQtyWrittenOff} unit(s) written off). Updated across Inventory, Closing Stock & Master Stock Book.`
        );
        if (mAutoPdf) {
          downloadSingleWriteOffVoucherPdf([created], db.company);
        }
      }
      setModal(null);
      return;
    }

    if (modal.kind === 'delete-product') {
      const createdList = onDeleteProductWriteOff({
        itemId: modal.item.id,
        date: mDate,
        reason: mReason,
        notes: mNotes.trim(),
      });
      if (createdList.length > 0) {
        const totalOut = createdList.reduce((s, w) => s + w.totalQtyWrittenOff, 0);
        setLastActivityEntries(createdList);
        setLastActivityMsg(
          `Deleted product ${modal.item.name} completely (${createdList.length} batch record(s), ${totalOut} unit(s) written off). Updated across Inventory, Closing Stock & Master Stock Book.`
        );
        if (mAutoPdf) {
          downloadSingleWriteOffVoucherPdf(createdList, db.company);
        }
      }
      setModal(null);
      return;
    }

    if (modal.kind === 'edit-log') {
      const newPur = Math.max(0, Math.floor(Number(mQtyStr) || 0));
      const newFree = Math.max(0, Math.floor(Number(mFreeStr) || 0));
      const isQtyEditable = modal.entry.actionType === 'partial-qty';
      if (isQtyEditable && newPur + newFree <= 0) {
        setMError('Written-off quantity must be greater than 0. Use Reverse to undo completely.');
        return;
      }

      const updated = onUpdateWriteOff({
        id: modal.entry.id,
        date: mDate,
        reason: mReason,
        qtyWrittenOff: isQtyEditable ? newPur : modal.entry.qtyWrittenOff,
        freeQtyWrittenOff: isQtyEditable ? newFree : modal.entry.freeQtyWrittenOff,
        notes: mNotes.trim(),
      });
      if (!updated) {
        setMError('Could not update entry because requested quantity exceeds available batch stock.');
        return;
      }
      setLastActivityEntries([updated]);
      setLastActivityMsg(
        `Updated write-off record ${updated.refNo} (${updated.itemName}). Stock and Master Stock Book are synchronized.`
      );
      if (mAutoPdf) {
        downloadSingleWriteOffVoucherPdf([updated], db.company);
      }
      setModal(null);
    }
  };

  const handleExportLogCsv = () => {
    downloadCsvFile(`Karan_Expiry_Damaged_Log_${today}.csv`, [
      [
        'Ref No',
        'Date',
        'Product Name',
        'Packing',
        'Company',
        'HSN',
        'Batch No',
        'Expiry',
        'Action',
        'Reason',
        'Prev Pur Qty',
        'Prev Free Qty',
        'Removed Pur Qty',
        'Removed Free Qty',
        'Total Removed',
        'Remaining Pur Qty',
        'Remaining Free Qty',
        'Purchase Rate',
        'PTR',
        'MRP',
        'Loss (Purchase Value)',
        'Loss (PTR Value)',
        'Loss (MRP Value)',
        'Notes',
      ],
      ...filteredLogs.map((w) => [
        w.refNo,
        w.date,
        w.itemName,
        w.packing,
        w.company,
        w.hsn,
        w.batchNo,
        w.expiry,
        getWriteOffActionLabel(w.actionType),
        getWriteOffReasonLabel(w.reason),
        w.prevQty,
        w.prevFreeQty,
        w.qtyWrittenOff,
        w.freeQtyWrittenOff,
        w.totalQtyWrittenOff,
        w.remainingQty,
        w.remainingFreeQty,
        w.purchaseRate,
        w.ptr,
        w.mrp,
        w.lossPurchaseValue,
        w.lossPtrValue,
        w.lossMrpValue,
        w.notes || '',
      ]),
    ]);
  };

  const toggleExpand = (itemId: string) => {
    setExpandedIds((prev) => ({ ...prev, [itemId]: !prev[itemId] }));
  };

  const renderReasonBadge = (reason: WriteOffReason) => {
    const cls =
      reason === 'expired'
        ? 'bg-red-100 text-red-700'
        : reason === 'short-expiry'
        ? 'bg-amber-100 text-amber-800'
        : reason === 'damaged'
        ? 'bg-orange-100 text-orange-800'
        : 'bg-slate-100 text-slate-700';
    return (
      <span className={`inline-block rounded px-2 py-0.5 text-[10px] font-bold ${cls}`}>
        {getWriteOffReasonLabel(reason)}
      </span>
    );
  };

  const renderActionBadge = (action: StockWriteOff['actionType']) => {
    const cls =
      action === 'delete-product'
        ? 'bg-red-600 text-white'
        : action === 'delete-batch'
        ? 'bg-[#0B2A63] text-white'
        : 'bg-blue-100 text-[#0B2A63]';
    return (
      <span className={`inline-block rounded px-2 py-0.5 text-[10px] font-bold ${cls}`}>
        {getWriteOffActionLabel(action)}
      </span>
    );
  };

  const canReverseEntry = (entry: StockWriteOff): boolean => {
    return db.items.some((i) => i.id === entry.itemId);
  };

  // Live preview values for modal
  const previewQty = Math.max(0, Math.floor(Number(mQtyStr) || 0));
  const previewFree = Math.max(0, Math.floor(Number(mFreeStr) || 0));

  return (
    <div className="space-y-5">
      {/* Post-Activity Confirmation Banner with Instant PDF Download */}
      {lastActivityMsg && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-xs text-emerald-900">
          <div className="flex items-start gap-2.5 min-w-0">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#179642]" />
            <span className="font-medium">{lastActivityMsg}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {lastActivityEntries.length > 0 && (
              <button
                type="button"
                onClick={() => downloadSingleWriteOffVoucherPdf(lastActivityEntries, db.company)}
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-[#0B2A63] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#08204c]"
              >
                <FileText className="h-3.5 w-3.5" />
                <span>Download Activity PDF</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setActiveTab('history')}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-emerald-400 bg-white px-3 py-1.5 text-xs font-semibold text-emerald-900 hover:bg-emerald-100"
            >
              <span>View Log</span>
            </button>
            <button
              type="button"
              onClick={() => setLastActivityMsg('')}
              className="rounded p-1 text-emerald-700 hover:bg-emerald-100"
              aria-label="Dismiss message"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* KPI Summary Cards */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <button
          type="button"
          onClick={() => {
            setActiveTab('stock');
            setStockFilter('expired');
          }}
          className="rounded-xl border border-red-200 bg-red-50/50 p-4 text-left transition-colors hover:bg-red-50 dark:border-red-900/50 dark:bg-red-950/20"
        >
          <div className="flex items-center justify-between text-xs font-semibold text-red-700 dark:text-red-400">
            <span>Expired Batches in Stock</span>
            <AlertCircle className="h-4 w-4" />
          </div>
          <div className="mt-1.5 font-mono text-2xl font-bold text-red-700 tabular-nums dark:text-red-400">
            {stockMetrics.expiredBatches}
          </div>
          <div className="mt-1 font-mono text-xs text-red-700/80 tabular-nums dark:text-red-300/80">
            {stockMetrics.expiredUnits} units · PTR {formatINR(stockMetrics.expiredPtrVal)}
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveTab('stock');
            setStockFilter('short-expiry');
          }}
          className="rounded-xl border border-amber-200 bg-amber-50/50 p-4 text-left transition-colors hover:bg-amber-50 dark:border-amber-900/50 dark:bg-amber-950/20"
        >
          <div className="flex items-center justify-between text-xs font-semibold text-amber-800 dark:text-amber-400">
            <span>Short Expiry (≤ 90 Days)</span>
            <AlertTriangle className="h-4 w-4" />
          </div>
          <div className="mt-1.5 font-mono text-2xl font-bold text-amber-800 tabular-nums dark:text-amber-400">
            {stockMetrics.shortBatches}
          </div>
          <div className="mt-1 font-mono text-xs text-amber-800/80 tabular-nums dark:text-amber-300/80">
            {stockMetrics.shortUnits} units · PTR {formatINR(stockMetrics.shortPtrVal)}
          </div>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('history')}
          className="rounded-xl border border-slate-200 bg-white p-4 text-left transition-colors hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Written-Off Units (All Time)</span>
            <PackageX className="h-4 w-4 text-[#0B2A63] dark:text-blue-300" />
          </div>
          <div className="mt-1.5 font-mono text-2xl font-bold text-[#0B2A63] tabular-nums dark:text-blue-300">
            {stockMetrics.totalWrittenOffUnits}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {writeOffs.length} recorded write-off entry(s)
          </div>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('history')}
          className="rounded-xl border border-slate-200 bg-white p-4 text-left transition-colors hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Total Write-Off Loss</span>
            <Download className="h-4 w-4 text-[#179642]" />
          </div>
          <div className="mt-1.5 font-mono text-2xl font-bold text-slate-900 tabular-nums dark:text-slate-100">
            {formatINR(stockMetrics.totalLossPur)}
          </div>
          <div className="mt-1 font-mono text-xs text-slate-500 tabular-nums dark:text-slate-400">
            PTR Value: {formatINR(stockMetrics.totalLossPtr)}
          </div>
        </button>
      </section>

      {/* Main View Switcher + Global Statement Download */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap rounded-lg border border-slate-200 bg-slate-100 p-1 dark:border-slate-800 dark:bg-slate-900">
          <button
            type="button"
            onClick={() => setActiveTab('stock')}
            className={`min-h-[38px] rounded-md px-4 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              activeTab === 'stock'
                ? 'bg-white text-[#0B2A63] shadow-sm dark:bg-slate-800 dark:text-blue-300'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
            }`}
          >
            Active Stock &amp; Write-Off ({db.items.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('history')}
            className={`min-h-[38px] rounded-md px-4 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              activeTab === 'history'
                ? 'bg-white text-[#0B2A63] shadow-sm dark:bg-slate-800 dark:text-blue-300'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
            }`}
          >
            Write-Off Log &amp; PDF Statements ({writeOffs.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={db.items.length === 0}
            onClick={() => openQuickDamagedModal(undefined, 'damaged')}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-orange-600 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-700 disabled:opacity-50 whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            <span>Mark Damaged / Write Off</span>
          </button>
          <button
            type="button"
            disabled={writeOffs.length === 0}
            onClick={() =>
              downloadWriteOffActivityPdf(
                activeTab === 'history' ? filteredLogs : writeOffs,
                db.company,
                activeTab === 'history'
                  ? {
                      fromDate: logFromDate || undefined,
                      toDate: logToDate || undefined,
                      filterLabel:
                        logReasonFilter !== 'all'
                          ? `Reason: ${getWriteOffReasonLabel(logReasonFilter)}`
                          : 'All Reasons',
                    }
                  : undefined
              )
            }
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#0B2A63] px-4 py-2 text-xs font-semibold text-white hover:bg-[#08204c] disabled:opacity-50 whitespace-nowrap"
          >
            <FileText className="h-4 w-4" />
            <span>Download PDF Statement</span>
          </button>
        </div>
      </div>

      {/* TAB 1: ACTIVE STOCK & WRITE-OFF */}
      {activeTab === 'stock' && (
        <div className="space-y-4">
          <div className="flex flex-col justify-between gap-3 md:flex-row md:items-center">
            <div className="inline-flex flex-wrap rounded-lg border border-slate-200 bg-slate-100 p-1 dark:border-slate-800 dark:bg-slate-900">
              {[
                { id: 'all', label: `All (${db.items.length})` },
                { id: 'expired', label: `Expired (${stockMetrics.expiredBatches})` },
                { id: 'short-expiry', label: `Short Expiry (${stockMetrics.shortBatches})` },
                { id: 'active', label: 'Healthy Stock' },
                { id: 'zero', label: 'Zero Stock' },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStockFilter(tab.id as StockFilter)}
                  className={`min-h-[34px] rounded-md px-3 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                    stockFilter === tab.id
                      ? 'bg-white text-[#0B2A63] shadow-sm dark:bg-slate-800 dark:text-blue-300'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="relative w-full md:w-72">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={stockSearch}
                onChange={(e) => setStockSearch(e.target.value)}
                placeholder="Search medicine, batch, company..."
                className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-xs focus:border-[#0B2A63] focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            {filteredItems.length === 0 ? (
              <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
                No products or batches match the current filter.
              </div>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {filteredItems.map((itm) => {
                  const totalClosing = getItemClosingStock(itm);
                  const hasExpired = itm.batches.some(
                    (b) => getBatchClosingStock(b) > 0 && getExpiryStatus(b.expiry) === 'expired'
                  );
                  const hasShort = itm.batches.some(
                    (b) => getBatchClosingStock(b) > 0 && getExpiryStatus(b.expiry) === 'near-expiry'
                  );
                  const isExpanded =
                    expandedIds[itm.id] ??
                    (stockFilter === 'expired' || stockFilter === 'short-expiry' || hasExpired);

                  return (
                    <div key={itm.id}>
                      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 hover:bg-slate-50 dark:hover:bg-slate-800/50">
                        <button
                          type="button"
                          onClick={() => toggleExpand(itm.id)}
                          className="flex min-w-0 flex-1 items-center gap-3 text-left"
                        >
                          {isExpanded ? (
                            <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
                          ) : (
                            <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
                          )}
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="truncate text-sm font-bold text-slate-900 dark:text-slate-100">
                                {itm.name}
                              </span>
                              {hasExpired && (
                                <span className="rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-bold text-red-700">
                                  EXPIRED
                                </span>
                              )}
                              {!hasExpired && hasShort && (
                                <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                                  SHORT EXPIRY
                                </span>
                              )}
                            </div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-slate-500 dark:text-slate-400">
                              <span>{itm.company}</span>
                              <span>·</span>
                              <span>{itm.packing}</span>
                              <span>·</span>
                              <span className="font-mono">HSN {itm.hsn}</span>
                              <span>·</span>
                              <span className="font-mono">Rack {itm.rackLocation}</span>
                            </div>
                          </div>
                        </button>

                        <div className="flex flex-wrap items-center gap-3 shrink-0">
                          <div className="text-right">
                            <div className="font-mono text-sm font-bold text-[#0B2A63] tabular-nums dark:text-blue-300">
                              {totalClosing} Closing Stock
                            </div>
                            <div className="font-mono text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                              {itm.batches.length} batch(es)
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              disabled={totalClosing <= 0}
                              onClick={() => openMarkDamagedForItem(itm)}
                              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-orange-300 bg-orange-50 px-3 py-1.5 text-xs font-semibold text-orange-800 hover:bg-orange-100 disabled:opacity-40 whitespace-nowrap dark:border-orange-800 dark:bg-orange-950/30 dark:text-orange-300"
                            >
                              <PackageX className="h-3.5 w-3.5" />
                              <span>Mark Damaged</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => openDeleteProductModal(itm)}
                              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50 whitespace-nowrap dark:border-red-900/60 dark:bg-slate-900 dark:text-red-400 dark:hover:bg-red-950/30"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              <span>Delete Product</span>
                            </button>
                          </div>
                        </div>
                      </div>

                      {isExpanded && (
                        <div className="border-t border-slate-100 bg-slate-50/70 px-4 py-3 dark:border-slate-800 dark:bg-slate-800/30">
                          {itm.batches.length === 0 ? (
                            <div className="text-xs text-slate-500 dark:text-slate-400">
                              No batches exist for this product. You can use{' '}
                              <strong>Delete Product</strong> above to write it off from inventory.
                            </div>
                          ) : (
                            <div className="overflow-x-auto">
                              <table className="w-full text-left text-xs">
                                <thead>
                                  <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-700 dark:text-slate-400">
                                    <th className="py-1.5 pr-3 font-semibold">Batch No</th>
                                    <th className="py-1.5 pr-3 font-semibold">Expiry</th>
                                    <th className="py-1.5 pr-3 font-semibold">Status</th>
                                    <th className="py-1.5 px-2 text-right font-semibold">Pur Qty</th>
                                    <th className="py-1.5 px-2 text-right font-semibold">Free Qty</th>
                                    <th className="py-1.5 px-2 text-right font-semibold text-[#0B2A63] dark:text-blue-300">
                                      Closing
                                    </th>
                                    <th className="py-1.5 px-2 text-right font-semibold">Pur. Rate</th>
                                    <th className="py-1.5 px-2 text-right font-semibold">PTR</th>
                                    <th className="py-1.5 px-2 text-right font-semibold">Value (PTR)</th>
                                    <th className="py-1.5 pl-3 text-right font-semibold">Actions</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-200/70 dark:divide-slate-700/60">
                                  {itm.batches.map((b) => {
                                    const status = getExpiryStatus(b.expiry);
                                    const closing = getBatchClosingStock(b);
                                    return (
                                      <tr
                                        key={b.id}
                                        className={
                                          status === 'expired' && closing > 0
                                            ? 'bg-red-50/60 dark:bg-red-950/20'
                                            : status === 'near-expiry' && closing > 0
                                            ? 'bg-amber-50/50 dark:bg-amber-950/20'
                                            : ''
                                        }
                                      >
                                        <td className="py-2 pr-3 font-mono font-semibold text-slate-900 dark:text-slate-100">
                                          {b.batchNo}
                                        </td>
                                        <td className="py-2 pr-3 font-mono">
                                          {formatExpiryDisplay(b.expiry)}
                                        </td>
                                        <td className="py-2 pr-3">
                                          <span
                                            className={`font-semibold ${
                                              status === 'expired'
                                                ? 'text-red-600 dark:text-red-400'
                                                : status === 'near-expiry'
                                                ? 'text-amber-700 dark:text-amber-400'
                                                : 'text-[#179642] dark:text-emerald-400'
                                            }`}
                                          >
                                            {status === 'expired'
                                              ? 'Expired'
                                              : status === 'near-expiry'
                                              ? 'Short Expiry'
                                              : 'Healthy'}
                                          </span>
                                        </td>
                                        <td className="py-2 px-2 text-right font-mono tabular-nums">
                                          {b.qty}
                                        </td>
                                        <td className="py-2 px-2 text-right font-mono text-slate-600 tabular-nums dark:text-slate-400">
                                          {b.freeQty}
                                        </td>
                                        <td className="py-2 px-2 text-right font-mono font-bold text-[#0B2A63] tabular-nums dark:text-blue-300">
                                          {closing}
                                        </td>
                                        <td className="py-2 px-2 text-right font-mono tabular-nums">
                                          {formatNumber(b.purchaseRate)}
                                        </td>
                                        <td className="py-2 px-2 text-right font-mono tabular-nums">
                                          {formatNumber(b.ptr)}
                                        </td>
                                        <td className="py-2 px-2 text-right font-mono font-semibold tabular-nums">
                                          {formatINR((Number(b.qty) || 0) * (Number(b.ptr) || 0))}
                                        </td>
                                        <td className="py-2 pl-3 text-right">
                                          <div className="inline-flex flex-wrap justify-end gap-1.5">
                                            <button
                                              type="button"
                                              disabled={closing <= 0}
                                              onClick={() => openQtyModal(itm, b, 'damaged')}
                                              className="inline-flex min-h-[32px] items-center gap-1 rounded-md border border-orange-300 bg-orange-50 px-2.5 py-1 text-[11px] font-semibold text-orange-800 hover:bg-orange-100 disabled:opacity-40 whitespace-nowrap dark:border-orange-800 dark:bg-orange-950/30 dark:text-orange-300"
                                            >
                                              <PackageX className="h-3 w-3" />
                                              <span>Mark Damaged / Qty</span>
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => openDeleteBatchModal(itm, b)}
                                              className="inline-flex min-h-[32px] items-center gap-1 rounded-md border border-red-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-red-600 hover:bg-red-50 whitespace-nowrap dark:border-red-900/60 dark:bg-slate-900 dark:text-red-400"
                                            >
                                              <Trash2 className="h-3 w-3" />
                                              <span>Delete Batch</span>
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
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: WRITE-OFF LOG & PDF STATEMENTS */}
      {activeTab === 'history' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                  From Date
                </label>
                <input
                  type="date"
                  value={logFromDate}
                  onChange={(e) => setLogFromDate(e.target.value)}
                  className="min-h-[38px] w-full rounded-lg border border-slate-300 bg-white px-2.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                  To Date
                </label>
                <input
                  type="date"
                  value={logToDate}
                  onChange={(e) => setLogToDate(e.target.value)}
                  className="min-h-[38px] w-full rounded-lg border border-slate-300 bg-white px-2.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                  Reason
                </label>
                <select
                  value={logReasonFilter}
                  onChange={(e) => setLogReasonFilter(e.target.value as typeof logReasonFilter)}
                  className="min-h-[38px] w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="all">All Reasons</option>
                  {REASON_OPTIONS.map((r) => (
                    <option key={r.value} value={r.value}>
                      {r.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                  Action Type
                </label>
                <select
                  value={logActionFilter}
                  onChange={(e) => setLogActionFilter(e.target.value as typeof logActionFilter)}
                  className="min-h-[38px] w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="all">All Actions</option>
                  <option value="partial-qty">Qty Adjusted</option>
                  <option value="delete-batch">Batch Deleted</option>
                  <option value="delete-product">Product Deleted</option>
                </select>
              </div>
              <div className="lg:col-span-2">
                <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                  Search Log
                </label>
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={logSearch}
                    onChange={(e) => setLogSearch(e.target.value)}
                    placeholder="Ref no, product, batch, notes..."
                    className="min-h-[38px] w-full rounded-lg border border-slate-300 bg-white pl-8 pr-3 text-xs dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
              </div>
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3 dark:border-slate-800">
              <div className="font-mono text-xs text-slate-600 tabular-nums dark:text-slate-300">
                Showing <strong>{filteredLogs.length}</strong> entry(s) · Removed:{' '}
                <strong className="text-red-600">-{filteredLogTotals.units}</strong> units · Pur
                Loss: <strong>{formatINR(filteredLogTotals.lossPur)}</strong> · PTR Loss:{' '}
                <strong>{formatINR(filteredLogTotals.lossPtr)}</strong>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={filteredLogs.length === 0}
                  onClick={handleExportLogCsv}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5 text-[#179642]" />
                  <span>Export CSV</span>
                </button>
                <button
                  type="button"
                  disabled={filteredLogs.length === 0}
                  onClick={() =>
                    downloadWriteOffActivityPdf(filteredLogs, db.company, {
                      fromDate: logFromDate || undefined,
                      toDate: logToDate || undefined,
                      filterLabel:
                        logReasonFilter !== 'all'
                          ? `Reason: ${getWriteOffReasonLabel(logReasonFilter)}`
                          : 'All Reasons',
                    })
                  }
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#0B2A63] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#08204c] disabled:opacity-50"
                >
                  <FileText className="h-3.5 w-3.5" />
                  <span>PDF Statement</span>
                </button>
              </div>
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            {filteredLogs.length === 0 ? (
              <div className="p-10 text-center">
                <PackageX className="mx-auto h-9 w-9 text-slate-300 dark:text-slate-600" />
                <div className="mt-2 text-sm font-semibold text-slate-800 dark:text-slate-200">
                  No Expiry / Damaged Write-Off Records Yet
                </div>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Switch to &ldquo;Active Stock &amp; Write-Off&rdquo; to reduce damaged quantities, delete expired batches, or remove products.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-800/70 dark:text-slate-300">
                      <th className="px-3 py-3 font-semibold">Ref / Date</th>
                      <th className="px-3 py-3 font-semibold">Product &amp; Batch</th>
                      <th className="px-3 py-3 font-semibold">Action / Reason</th>
                      <th className="px-3 py-3 text-right font-semibold">Before → Removed → Rem.</th>
                      <th className="px-3 py-3 text-right font-semibold">Loss (Pur / PTR)</th>
                      <th className="px-3 py-3 text-right font-semibold">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredLogs.map((w) => {
                      const prevTotal = w.prevQty + w.prevFreeQty;
                      const remTotal = w.remainingQty + w.remainingFreeQty;
                      const reversible = canReverseEntry(w);
                      return (
                        <tr key={w.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                          <td className="px-3 py-2.5 whitespace-nowrap">
                            <div className="font-mono font-bold text-[#0B2A63] dark:text-blue-300">
                              {w.refNo}
                            </div>
                            <div className="font-mono text-[11px] text-slate-500">
                              {formatDateDisplay(w.date)}
                            </div>
                          </td>
                          <td className="px-3 py-2.5">
                            <div className="font-bold text-slate-900 dark:text-slate-100">
                              {w.itemName}
                            </div>
                            <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                              {w.batchNo === '-'
                                ? 'No batches'
                                : `Batch ${w.batchNo} · Exp ${formatExpiryDisplay(w.expiry)}`}
                              {w.packing ? ` · ${w.packing}` : ''}
                            </div>
                            {w.notes && (
                              <div className="mt-0.5 text-[11px] italic text-slate-500">
                                Note: {w.notes}
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-2.5">
                            <div className="flex flex-wrap gap-1">
                              {renderActionBadge(w.actionType)}
                              {renderReasonBadge(w.reason)}
                            </div>
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                            <span className="text-slate-600 dark:text-slate-400">{prevTotal}</span>
                            <span className="mx-1.5 text-slate-400">→</span>
                            <span className="font-bold text-red-600 dark:text-red-400">
                              -{w.totalQtyWrittenOff}
                            </span>
                            {w.freeQtyWrittenOff > 0 && (
                              <span className="ml-1 text-[10px] text-slate-500">
                                ({w.qtyWrittenOff}+{w.freeQtyWrittenOff}F)
                              </span>
                            )}
                            <span className="mx-1.5 text-slate-400">→</span>
                            <span className="font-bold text-[#0B2A63] dark:text-blue-300">
                              {remTotal}
                            </span>
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                            <div className="font-bold text-slate-900 dark:text-slate-100">
                              {formatINR(w.lossPurchaseValue)}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              PTR {formatINR(w.lossPtrValue)}
                            </div>
                          </td>
                          <td className="px-3 py-2.5 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => downloadSingleWriteOffVoucherPdf([w], db.company)}
                                className="inline-flex min-h-[32px] items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-[#0B2A63] hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-blue-300"
                                title="Download PDF Voucher"
                              >
                                <FileText className="h-3.5 w-3.5" />
                                <span>PDF</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => openEditLogModal(w)}
                                className="inline-flex min-h-[32px] items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                                title="Edit Entry"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              {reversible && (
                                <button
                                  type="button"
                                  onClick={() => setPendingReverse(w)}
                                  className="inline-flex min-h-[32px] items-center gap-1 rounded-md border border-amber-300 bg-white px-2 py-1 text-[11px] font-semibold text-amber-800 hover:bg-amber-50 dark:border-amber-800 dark:bg-slate-800 dark:text-amber-300"
                                  title="Reverse & Restore Stock"
                                >
                                  <RotateCcw className="h-3.5 w-3.5" />
                                </button>
                              )}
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

      {/* WRITE-OFF / DELETE / EDIT MODAL */}
      {modal && (() => {
        const activeQtyItem =
          modal.kind === 'qty'
            ? modal.item
            : modal.kind === 'quick'
            ? db.items.find((i) => i.id === modal.itemId)
            : undefined;
        const activeQtyBatch =
          modal.kind === 'qty'
            ? modal.batch
            : modal.kind === 'quick'
            ? activeQtyItem?.batches.find((b) => b.id === modal.batchId)
            : undefined;
        const isQtyMode = modal.kind === 'qty' || modal.kind === 'quick';
        const showQtyInputs =
          isQtyMode || (modal.kind === 'edit-log' && modal.entry.actionType === 'partial-qty');

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4">
            <form
              onSubmit={handleConfirmModal}
              className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-700 dark:bg-slate-900"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                    {modal.kind === 'quick' && 'Mark Damaged / Write Off Stock'}
                    {modal.kind === 'qty' && `Mark Damaged / Write Off · ${modal.item.name}`}
                    {modal.kind === 'delete-batch' && `Delete Batch · ${modal.batch.batchNo}`}
                    {modal.kind === 'delete-product' && `Delete Product · ${modal.item.name}`}
                    {modal.kind === 'edit-log' && `Edit Write-Off Entry · ${modal.entry.refNo}`}
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    {modal.kind === 'quick' &&
                      'Choose a purchased product and batch, pick Damaged / Expired / Short Expiry, and enter the quantity to remove.'}
                    {modal.kind === 'qty' &&
                      `Batch ${modal.batch.batchNo} · Exp ${formatExpiryDisplay(modal.batch.expiry)} · Available: ${modal.batch.qty} Pur + ${modal.batch.freeQty} Free`}
                    {modal.kind === 'delete-batch' &&
                      `${modal.item.name} · Exp ${formatExpiryDisplay(modal.batch.expiry)} · Removes entire batch (${modal.batch.qty} Pur + ${modal.batch.freeQty} Free = ${getBatchClosingStock(modal.batch)} units)`}
                    {modal.kind === 'delete-product' &&
                      `Removes product completely from Inventory (${modal.item.batches.length} batch(es), ${getItemClosingStock(modal.item)} total closing units). Historical records remain safe in Stock & Sales Book.`}
                    {modal.kind === 'edit-log' &&
                      `${modal.entry.itemName} · Batch ${modal.entry.batchNo}`}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setModal(null)}
                  className="rounded p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {mError && (
                <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
                  {mError}
                </div>
              )}

              {/* Quick Product & Batch Picker */}
              {modal.kind === 'quick' && (
                <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400">
                      Product *
                    </label>
                    <select
                      value={modal.itemId}
                      onChange={(e) => {
                        const nextItem = db.items.find((i) => i.id === e.target.value);
                        const nextBatch =
                          nextItem?.batches.find((b) => getBatchClosingStock(b) > 0) ??
                          nextItem?.batches[0];
                        setModal({
                          kind: 'quick',
                          itemId: e.target.value,
                          batchId: nextBatch?.id ?? '',
                        });
                        setMQtyStr(nextBatch && nextBatch.qty > 0 ? '1' : '0');
                        setMFreeStr('0');
                        setMError('');
                      }}
                      className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium dark:border-slate-700 dark:bg-slate-950"
                    >
                      {[...db.items]
                        .sort((a, b) => a.name.localeCompare(b.name))
                        .map((itm) => (
                          <option key={itm.id} value={itm.id}>
                            {itm.name} ({getItemClosingStock(itm)} in stock)
                          </option>
                        ))}
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400">
                      Batch *
                    </label>
                    <select
                      value={modal.batchId}
                      onChange={(e) => {
                        const nextBatch = activeQtyItem?.batches.find(
                          (b) => b.id === e.target.value
                        );
                        setModal({ ...modal, batchId: e.target.value });
                        setMQtyStr(nextBatch && nextBatch.qty > 0 ? '1' : '0');
                        setMFreeStr('0');
                        setMError('');
                      }}
                      className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                    >
                      {!activeQtyItem || activeQtyItem.batches.length === 0 ? (
                        <option value="">No batches available</option>
                      ) : (
                        activeQtyItem.batches.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.batchNo} · Exp {formatExpiryDisplay(b.expiry)} · {b.qty} Pur +{' '}
                            {b.freeQty} Free
                          </option>
                        ))
                      )}
                    </select>
                  </div>
                </div>
              )}

              <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-400">
                    Reason *
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    {[
                      { value: 'damaged' as WriteOffReason, label: 'Damaged / Breakage' },
                      { value: 'expired' as WriteOffReason, label: 'Expired' },
                      { value: 'short-expiry' as WriteOffReason, label: 'Short Expiry' },
                      { value: 'other' as WriteOffReason, label: 'Other Write-Off' },
                    ].map((opt) => {
                      const active = mReason === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => setMReason(opt.value)}
                          className={`min-h-[38px] rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                            active
                              ? opt.value === 'damaged'
                                ? 'border-orange-600 bg-orange-600 text-white'
                                : opt.value === 'expired'
                                ? 'border-red-600 bg-red-600 text-white'
                                : opt.value === 'short-expiry'
                                ? 'border-amber-600 bg-amber-600 text-white'
                                : 'border-[#0B2A63] bg-[#0B2A63] text-white'
                              : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400">
                    Activity Date *
                  </label>
                  <input
                    required
                    type="date"
                    value={mDate}
                    onChange={(e) => setMDate(e.target.value)}
                    className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>

                {showQtyInputs && (
                  <>
                    <div>
                      <div className="mb-1 flex items-center justify-between">
                        <label className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                          Purchased Qty to Remove
                        </label>
                        {isQtyMode && activeQtyBatch && (
                          <button
                            type="button"
                            onClick={() => setMQtyStr(String(activeQtyBatch.qty))}
                            className="text-[11px] font-semibold text-[#0B2A63] hover:underline"
                          >
                            All ({activeQtyBatch.qty})
                          </button>
                        )}
                      </div>
                      <input
                        type="number"
                        min={0}
                        max={isQtyMode && activeQtyBatch ? activeQtyBatch.qty : undefined}
                        value={mQtyStr}
                        onChange={(e) => setMQtyStr(e.target.value)}
                        className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-sm font-semibold dark:border-slate-700 dark:bg-slate-950"
                      />
                    </div>
                    <div>
                      <div className="mb-1 flex items-center justify-between">
                        <label className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                          Free Qty to Remove
                        </label>
                        {isQtyMode && activeQtyBatch && (
                          <button
                            type="button"
                            onClick={() => setMFreeStr(String(activeQtyBatch.freeQty))}
                            className="text-[11px] font-semibold text-[#0B2A63] hover:underline"
                          >
                            All ({activeQtyBatch.freeQty})
                          </button>
                        )}
                      </div>
                      <input
                        type="number"
                        min={0}
                        max={isQtyMode && activeQtyBatch ? activeQtyBatch.freeQty : undefined}
                        value={mFreeStr}
                        onChange={(e) => setMFreeStr(e.target.value)}
                        className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-sm font-semibold dark:border-slate-700 dark:bg-slate-950"
                      />
                    </div>
                  </>
                )}

                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400">
                    Remarks / Notes (Printed on PDF Statement)
                  </label>
                  <input
                    type="text"
                    value={mNotes}
                    onChange={(e) => setMNotes(e.target.value)}
                    placeholder="e.g. Bottle broken during storage / damaged on delivery"
                    className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-xs dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
              </div>

              {/* Live Impact Preview */}
              {isQtyMode && activeQtyBatch && (
                <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs dark:border-slate-700 dark:bg-slate-800/60">
                  <div className="flex flex-wrap justify-between gap-2 font-mono tabular-nums">
                    <span>
                      Prev: <strong>{activeQtyBatch.qty + activeQtyBatch.freeQty}</strong>
                    </span>
                    <span className="font-bold text-red-600">
                      Write Off: -{previewQty + previewFree}
                    </span>
                    <span className="font-bold text-[#0B2A63]">
                      Remaining:{' '}
                      {Math.max(0, activeQtyBatch.qty - previewQty) +
                        Math.max(0, activeQtyBatch.freeQty - previewFree)}
                    </span>
                  </div>
                  <div className="mt-1 font-mono text-[11px] text-slate-500 tabular-nums">
                    Loss @ Pur: {formatINR(previewQty * (activeQtyBatch.purchaseRate || 0))} · Loss
                    @ PTR: {formatINR(previewQty * (activeQtyBatch.ptr || 0))}
                  </div>
                </div>
              )}

              {isQtyMode &&
                activeQtyBatch &&
                activeQtyBatch.qty - previewQty === 0 &&
                activeQtyBatch.freeQty - previewFree === 0 && (
                  <label className="mt-3 flex cursor-pointer items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={mRemoveIfZero}
                      onChange={(e) => setMRemoveIfZero(e.target.checked)}
                      className="h-4 w-4 accent-[#0B2A63]"
                    />
                    <span>Also remove empty batch row from Inventory</span>
                  </label>
                )}

              <label className="mt-3 flex cursor-pointer items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={mAutoPdf}
                  onChange={(e) => setMAutoPdf(e.target.checked)}
                  className="h-4 w-4 accent-[#0B2A63]"
                />
                <span>Auto-download PDF Activity Statement after confirming</span>
              </label>

              <div className="mt-5 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setModal(null)}
                  className="min-h-[40px] rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:text-slate-300"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className={`min-h-[40px] rounded-lg px-4 py-2 text-xs font-semibold text-white ${
                    modal.kind === 'delete-product' || modal.kind === 'delete-batch'
                      ? 'bg-red-600 hover:bg-red-700'
                      : mReason === 'damaged' && isQtyMode
                      ? 'bg-orange-600 hover:bg-orange-700'
                      : 'bg-[#0B2A63] hover:bg-[#08204c]'
                  }`}
                >
                  {isQtyMode &&
                    (mReason === 'damaged' ? 'Confirm Mark Damaged' : 'Confirm Write-Off')}
                  {modal.kind === 'delete-batch' && 'Delete Batch & Update Stock'}
                  {modal.kind === 'delete-product' && 'Delete Product & Update Stock'}
                  {modal.kind === 'edit-log' && 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        );
      })()}

      <ConfirmModal
        open={Boolean(pendingReverse)}
        title={`Reverse Write-Off ${pendingReverse?.refNo ?? ''}?`}
        description={
          pendingReverse
            ? `This will restore ${pendingReverse.qtyWrittenOff} Purchased + ${pendingReverse.freeQtyWrittenOff} Free unit(s) back to ${pendingReverse.itemName} (Batch ${pendingReverse.batchNo}) and update Inventory, Closing Stock & Master Stock Book.`
            : ''
        }
        confirmLabel="Reverse & Restore Stock"
        onCancel={() => setPendingReverse(null)}
        onConfirm={() => {
          if (pendingReverse) {
            const ok = onReverseWriteOff(pendingReverse.id);
            if (ok) {
              setLastActivityEntries([]);
              setLastActivityMsg(
                `Reversed ${pendingReverse.refNo} and restored ${pendingReverse.totalQtyWrittenOff} unit(s) back to ${pendingReverse.itemName} (Batch ${pendingReverse.batchNo}).`
              );
            }
          }
          setPendingReverse(null);
        }}
      />
    </div>
  );
};
