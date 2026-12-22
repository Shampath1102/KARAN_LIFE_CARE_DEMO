import { ErpDatabase, Item } from '../types/erp';
import { getItemClosingStock } from '../utils/formatters';

export interface ProductStatementRow {
  itemId: string;
  itemName: string;
  company: string;
  packing: string;
  hsn: string;
  openingStock: number;
  inwardBilledQty: number;
  inwardFreeQty: number;
  inwardTotalQty: number;
  billedSaleQty: number;
  freeSaleQty: number;
  returnQty: number;
  billedPlusFreeQty: number; // Billed + Free (net of returns)
  writeOffQty: number; // Expiry / Damaged Goods write-offs
  totalSalesAmount: number;
  closingStock: number;
  ptrRate: number;
  closingPtrValue: number;
}

export interface DailyProductBreakdown {
  itemId: string;
  itemName: string;
  packing: string;
  openingStock: number;
  inwardTotalQty: number;
  billedSaleQty: number;
  freeSaleQty: number;
  returnQty: number;
  billedPlusFreeQty: number;
  writeOffQty: number;
  totalSalesAmount: number;
  closingStock: number;
}

export interface DailyStatementRow {
  date: string; // YYYY-MM-DD
  openingStock: number;
  inwardBilledQty: number;
  inwardFreeQty: number;
  inwardTotalQty: number;
  billedSaleQty: number;
  freeSaleQty: number;
  returnQty: number;
  billedPlusFreeQty: number;
  writeOffQty: number;
  totalSalesAmount: number;
  closingStock: number;
  invoiceCount: number;
  purchaseCount: number;
  writeOffCount: number;
  products: DailyProductBreakdown[];
}

export interface StockSalesStatementReport {
  fromDate: string;
  toDate: string;
  dayCount: number;
  productRows: ProductStatementRow[];
  dailyRows: DailyStatementRow[];
  totals: {
    openingStock: number;
    inwardTotalQty: number;
    billedSaleQty: number;
    freeSaleQty: number;
    returnQty: number;
    billedPlusFreeQty: number;
    writeOffQty: number;
    totalSalesAmount: number;
    closingStock: number;
    closingPtrValue: number;
    invoiceCount: number;
    purchaseCount: number;
    writeOffCount: number;
  };
}

interface DayDelta {
  inwardBilled: number;
  inwardFree: number;
  inwardTotal: number;
  saleBilled: number;
  saleFree: number;
  returnQty: number;
  writeOffQty: number;
  salesAmount: number;
}

function emptyDelta(): DayDelta {
  return {
    inwardBilled: 0,
    inwardFree: 0,
    inwardTotal: 0,
    saleBilled: 0,
    saleFree: 0,
    returnQty: 0,
    writeOffQty: 0,
    salesAmount: 0,
  };
}

export function enumerateIsoDates(fromDate: string, toDate: string, maxDays = 366): string[] {
  if (!fromDate || !toDate || fromDate > toDate) return [];
  const start = new Date(`${fromDate}T00:00:00`);
  const end = new Date(`${toDate}T00:00:00`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return [];

  const result: string[] = [];
  const cursor = new Date(start.getTime());
  while (cursor <= end && result.length < maxDays) {
    const y = cursor.getFullYear();
    const m = String(cursor.getMonth() + 1).padStart(2, '0');
    const d = String(cursor.getDate()).padStart(2, '0');
    result.push(`${y}-${m}-${d}`);
    cursor.setDate(cursor.getDate() + 1);
  }
  return result;
}

export function computeMonthRange(yyyyMm: string): { fromDate: string; toDate: string } {
  const [yStr, mStr] = yyyyMm.split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  if (!year || !month) {
    const now = new Date();
    const y = now.getFullYear();
    const m = now.getMonth() + 1;
    const lastDay = new Date(y, m, 0).getDate();
    return {
      fromDate: `${y}-${String(m).padStart(2, '0')}-01`,
      toDate: `${y}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`,
    };
  }
  const lastDay = new Date(year, month, 0).getDate();
  return {
    fromDate: `${year}-${String(month).padStart(2, '0')}-01`,
    toDate: `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`,
  };
}

function getRepresentativePtr(item?: Item): number {
  if (!item || item.batches.length === 0) return 0;
  const active = item.batches.find((b) => b.qty + b.freeQty > 0);
  return Number((active ?? item.batches[0]).ptr) || 0;
}

/**
 * Computes exact historical Opening Stock, Stock Inward, Total Sales (Rs.),
 * Billed Sale + Free Qty, and Closing Stock as of `toDate` for every item
 * and day-by-day across [fromDate, toDate].
 */
export function buildStockSalesStatement(
  db: ErpDatabase,
  rawFromDate: string,
  rawToDate: string,
  options?: {
    itemIdFilter?: string; // 'all' or specific itemId
  }
): StockSalesStatementReport {
  const fromDate = rawFromDate <= rawToDate ? rawFromDate : rawToDate;
  const toDate = rawFromDate <= rawToDate ? rawToDate : rawFromDate;
  const itemFilter = options?.itemIdFilter && options.itemIdFilter !== 'all' ? options.itemIdFilter : null;

  // Map all known items (from master + any historical lines)
  const itemMap = new Map<
    string,
    {
      itemId: string;
      itemName: string;
      company: string;
      packing: string;
      hsn: string;
      currentLiveStock: number;
      ptrRate: number;
    }
  >();

  for (const itm of db.items) {
    if (itemFilter && itm.id !== itemFilter) continue;
    itemMap.set(itm.id, {
      itemId: itm.id,
      itemName: itm.name,
      company: itm.company,
      packing: itm.packing,
      hsn: itm.hsn,
      currentLiveStock: getItemClosingStock(itm),
      ptrRate: getRepresentativePtr(itm),
    });
  }

  for (const p of db.purchases) {
    for (const l of p.lines) {
      if (itemFilter && l.itemId !== itemFilter) continue;
      if (!itemMap.has(l.itemId)) {
        itemMap.set(l.itemId, {
          itemId: l.itemId,
          itemName: l.itemName,
          company: '',
          packing: l.packing || '',
          hsn: l.hsn || '',
          currentLiveStock: 0,
          ptrRate: Number(l.ptr) || 0,
        });
      }
    }
  }

  for (const s of db.sales) {
    for (const l of s.lines) {
      if (itemFilter && l.itemId !== itemFilter) continue;
      if (!itemMap.has(l.itemId)) {
        itemMap.set(l.itemId, {
          itemId: l.itemId,
          itemName: l.itemName,
          company: l.mfg || '',
          packing: l.packing || '',
          hsn: l.hsn || '',
          currentLiveStock: 0,
          ptrRate: Number(l.rate) || 0,
        });
      }
    }
  }

  for (const w of db.writeOffs || []) {
    if (itemFilter && w.itemId !== itemFilter) continue;
    if (!itemMap.has(w.itemId)) {
      itemMap.set(w.itemId, {
        itemId: w.itemId,
        itemName: w.itemName,
        company: w.company || '',
        packing: w.packing || '',
        hsn: w.hsn || '',
        currentLiveStock: 0,
        ptrRate: Number(w.ptr) || 0,
      });
    }
  }

  // Track stock delta strictly after toDate per item, and per-item per-date deltas within [fromDate, toDate]
  const deltaAfterToDate = new Map<string, number>();
  const periodTotalsByItem = new Map<string, DayDelta>();
  const dayItemDeltas = new Map<string, Map<string, DayDelta>>(); // date -> (itemId -> DayDelta)
  const dayDocCounts = new Map<string, { invoices: number; purchases: number; writeOffs: number }>();

  let periodInvoiceCount = 0;
  let periodPurchaseCount = 0;
  let periodWriteOffCount = 0;

  const getOrCreateDayItem = (date: string, itemId: string): DayDelta => {
    let byItem = dayItemDeltas.get(date);
    if (!byItem) {
      byItem = new Map();
      dayItemDeltas.set(date, byItem);
    }
    let delta = byItem.get(itemId);
    if (!delta) {
      delta = emptyDelta();
      byItem.set(itemId, delta);
    }
    return delta;
  };

  const getOrCreatePeriodItem = (itemId: string): DayDelta => {
    let delta = periodTotalsByItem.get(itemId);
    if (!delta) {
      delta = emptyDelta();
      periodTotalsByItem.set(itemId, delta);
    }
    return delta;
  };

  for (const p of db.purchases) {
    const pDate = p.date;
    if (!pDate) continue;
    const inPeriod = pDate >= fromDate && pDate <= toDate;
    let purchaseHasMatchedItem = false;

    for (const l of p.lines) {
      if (itemFilter && l.itemId !== itemFilter) continue;
      const qty = Number(l.qty) || 0;
      const free = Number(l.freeQty) || 0;
      const total = qty + free;

      if (pDate > toDate) {
        deltaAfterToDate.set(l.itemId, (deltaAfterToDate.get(l.itemId) || 0) + total);
      } else if (inPeriod) {
        purchaseHasMatchedItem = true;
        const pAgg = getOrCreatePeriodItem(l.itemId);
        pAgg.inwardBilled += qty;
        pAgg.inwardFree += free;
        pAgg.inwardTotal += total;

        const dAgg = getOrCreateDayItem(pDate, l.itemId);
        dAgg.inwardBilled += qty;
        dAgg.inwardFree += free;
        dAgg.inwardTotal += total;
      }
    }

    if (inPeriod && purchaseHasMatchedItem) {
      periodPurchaseCount += 1;
      const c = dayDocCounts.get(pDate) ?? { invoices: 0, purchases: 0, writeOffs: 0 };
      c.purchases += 1;
      dayDocCounts.set(pDate, c);
    }
  }

  for (const s of db.sales) {
    const sDate = s.date;
    if (!sDate) continue;
    const inPeriod = sDate >= fromDate && sDate <= toDate;
    const isCreditNote = s.billType === 'credit-note';
    let saleHasMatchedItem = false;

    for (const l of s.lines) {
      if (itemFilter && l.itemId !== itemFilter) continue;
      const qty = Number(l.qty) || 0;
      const free = Number(l.freeQty) || 0;
      const total = qty + free;
      const amt = Number(l.totalAmount) || 0;

      if (sDate > toDate) {
        // Sale subtracted stock; Credit note added stock back
        const stockChange = isCreditNote ? total : -total;
        deltaAfterToDate.set(l.itemId, (deltaAfterToDate.get(l.itemId) || 0) + stockChange);
      } else if (inPeriod) {
        saleHasMatchedItem = true;
        const pAgg = getOrCreatePeriodItem(l.itemId);
        const dAgg = getOrCreateDayItem(sDate, l.itemId);

        if (isCreditNote) {
          pAgg.returnQty += total;
          pAgg.salesAmount -= amt;
          dAgg.returnQty += total;
          dAgg.salesAmount -= amt;
        } else {
          pAgg.saleBilled += qty;
          pAgg.saleFree += free;
          pAgg.salesAmount += amt;
          dAgg.saleBilled += qty;
          dAgg.saleFree += free;
          dAgg.salesAmount += amt;
        }
      }
    }

    if (inPeriod && saleHasMatchedItem) {
      periodInvoiceCount += 1;
      const c = dayDocCounts.get(sDate) ?? { invoices: 0, purchases: 0, writeOffs: 0 };
      c.invoices += 1;
      dayDocCounts.set(sDate, c);
    }
  }

  for (const w of db.writeOffs || []) {
    const wDate = w.date;
    if (!wDate) continue;
    if (itemFilter && w.itemId !== itemFilter) continue;
    const total = Number(w.totalQtyWrittenOff) || 0;
    if (total <= 0) continue;

    if (wDate > toDate) {
      // Write-off reduced stock after toDate
      deltaAfterToDate.set(w.itemId, (deltaAfterToDate.get(w.itemId) || 0) - total);
    } else if (wDate >= fromDate && wDate <= toDate) {
      periodWriteOffCount += 1;
      const pAgg = getOrCreatePeriodItem(w.itemId);
      pAgg.writeOffQty += total;

      const dAgg = getOrCreateDayItem(wDate, w.itemId);
      dAgg.writeOffQty += total;

      const c = dayDocCounts.get(wDate) ?? { invoices: 0, purchases: 0, writeOffs: 0 };
      c.writeOffs += 1;
      dayDocCounts.set(wDate, c);
    }
  }

  // Build Product-wise Statement Rows
  const productRows: ProductStatementRow[] = [];
  const closingByItemAtToDate = new Map<string, number>();
  const openingByItemAtFromDate = new Map<string, number>();

  for (const meta of itemMap.values()) {
    const afterDelta = deltaAfterToDate.get(meta.itemId) || 0;
    const closingStock = Math.max(0, meta.currentLiveStock - afterDelta);
    const pAgg = periodTotalsByItem.get(meta.itemId) ?? emptyDelta();
    const billedPlusFreeQty = pAgg.saleBilled + pAgg.saleFree - pAgg.returnQty;
    const openingStock = Math.max(
      0,
      closingStock - pAgg.inwardTotal + billedPlusFreeQty + pAgg.writeOffQty
    );
    const totalSalesAmount = +pAgg.salesAmount.toFixed(2);
    const closingPtrValue = +(closingStock * meta.ptrRate).toFixed(2);

    closingByItemAtToDate.set(meta.itemId, closingStock);
    openingByItemAtFromDate.set(meta.itemId, openingStock);

    productRows.push({
      itemId: meta.itemId,
      itemName: meta.itemName,
      company: meta.company,
      packing: meta.packing,
      hsn: meta.hsn,
      openingStock,
      inwardBilledQty: pAgg.inwardBilled,
      inwardFreeQty: pAgg.inwardFree,
      inwardTotalQty: pAgg.inwardTotal,
      billedSaleQty: pAgg.saleBilled,
      freeSaleQty: pAgg.saleFree,
      returnQty: pAgg.returnQty,
      billedPlusFreeQty,
      writeOffQty: pAgg.writeOffQty,
      totalSalesAmount,
      closingStock,
      ptrRate: meta.ptrRate,
      closingPtrValue,
    });
  }

  productRows.sort(
    (a, b) =>
      b.totalSalesAmount - a.totalSalesAmount ||
      b.billedPlusFreeQty - a.billedPlusFreeQty ||
      a.itemName.localeCompare(b.itemName)
  );

  // Build Daily Stock, Sales & Closing Rows from fromDate to toDate
  let dateSequence = enumerateIsoDates(fromDate, toDate, 366);
  if (dateSequence.length === 0) {
    // Fallback if > 366 days: use dates with transactions + endpoints
    const activeDates = new Set<string>([fromDate, toDate]);
    for (const d of dayItemDeltas.keys()) activeDates.add(d);
    dateSequence = Array.from(activeDates).sort();
  }

  // Track running stock per item forward from openingByItemAtFromDate
  const runningStock = new Map<string, number>();
  for (const [id, openQty] of openingByItemAtFromDate.entries()) {
    runningStock.set(id, openQty);
  }

  const dailyRows: DailyStatementRow[] = [];

  for (const dateStr of dateSequence) {
    const byItem = dayItemDeltas.get(dateStr);
    const counts = dayDocCounts.get(dateStr) ?? { invoices: 0, purchases: 0, writeOffs: 0 };

    let dayOpeningTotal = 0;
    for (const qty of runningStock.values()) {
      dayOpeningTotal += qty;
    }

    let dayInwardBilled = 0;
    let dayInwardFree = 0;
    let dayInwardTotal = 0;
    let daySaleBilled = 0;
    let daySaleFree = 0;
    let dayReturnQty = 0;
    let dayWriteOffQty = 0;
    let daySalesAmount = 0;
    const productsMoved: DailyProductBreakdown[] = [];

    if (byItem) {
      for (const [itemId, d] of byItem.entries()) {
        const meta = itemMap.get(itemId);
        const itemOpen = runningStock.get(itemId) || 0;
        const netSold = d.saleBilled + d.saleFree - d.returnQty;
        const itemClose = Math.max(0, itemOpen + d.inwardTotal - netSold - d.writeOffQty);
        runningStock.set(itemId, itemClose);

        dayInwardBilled += d.inwardBilled;
        dayInwardFree += d.inwardFree;
        dayInwardTotal += d.inwardTotal;
        daySaleBilled += d.saleBilled;
        daySaleFree += d.saleFree;
        dayReturnQty += d.returnQty;
        dayWriteOffQty += d.writeOffQty;
        daySalesAmount += d.salesAmount;

        productsMoved.push({
          itemId,
          itemName: meta?.itemName || itemId,
          packing: meta?.packing || '',
          openingStock: itemOpen,
          inwardTotalQty: d.inwardTotal,
          billedSaleQty: d.saleBilled,
          freeSaleQty: d.saleFree,
          returnQty: d.returnQty,
          billedPlusFreeQty: netSold,
          writeOffQty: d.writeOffQty,
          totalSalesAmount: +d.salesAmount.toFixed(2),
          closingStock: itemClose,
        });
      }
      productsMoved.sort((a, b) => b.totalSalesAmount - a.totalSalesAmount || a.itemName.localeCompare(b.itemName));
    }

    let dayClosingTotal = 0;
    for (const qty of runningStock.values()) {
      dayClosingTotal += qty;
    }

    dailyRows.push({
      date: dateStr,
      openingStock: dayOpeningTotal,
      inwardBilledQty: dayInwardBilled,
      inwardFreeQty: dayInwardFree,
      inwardTotalQty: dayInwardTotal,
      billedSaleQty: daySaleBilled,
      freeSaleQty: daySaleFree,
      returnQty: dayReturnQty,
      billedPlusFreeQty: daySaleBilled + daySaleFree - dayReturnQty,
      writeOffQty: dayWriteOffQty,
      totalSalesAmount: +daySalesAmount.toFixed(2),
      closingStock: dayClosingTotal,
      invoiceCount: counts.invoices,
      purchaseCount: counts.purchases,
      writeOffCount: counts.writeOffs,
      products: productsMoved,
    });
  }

  const totals = productRows.reduce(
    (acc, r) => {
      acc.openingStock += r.openingStock;
      acc.inwardTotalQty += r.inwardTotalQty;
      acc.billedSaleQty += r.billedSaleQty;
      acc.freeSaleQty += r.freeSaleQty;
      acc.returnQty += r.returnQty;
      acc.billedPlusFreeQty += r.billedPlusFreeQty;
      acc.writeOffQty += r.writeOffQty;
      acc.totalSalesAmount = +(acc.totalSalesAmount + r.totalSalesAmount).toFixed(2);
      acc.closingStock += r.closingStock;
      acc.closingPtrValue = +(acc.closingPtrValue + r.closingPtrValue).toFixed(2);
      return acc;
    },
    {
      openingStock: 0,
      inwardTotalQty: 0,
      billedSaleQty: 0,
      freeSaleQty: 0,
      returnQty: 0,
      billedPlusFreeQty: 0,
      writeOffQty: 0,
      totalSalesAmount: 0,
      closingStock: 0,
      closingPtrValue: 0,
      invoiceCount: periodInvoiceCount,
      purchaseCount: periodPurchaseCount,
      writeOffCount: periodWriteOffCount,
    }
  );

  return {
    fromDate,
    toDate,
    dayCount: dateSequence.length,
    productRows,
    dailyRows,
    totals,
  };
}
