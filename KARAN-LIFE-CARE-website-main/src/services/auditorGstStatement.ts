import { ErpDatabase, PurchaseBill, SaleInvoice } from '../types/erp';
import { getIndianStateLabel } from '../utils/formatters';

export interface TaxAmounts {
  taxable: number;
  cgst: number;
  sgst: number;
  igst: number;
  totalTax: number;
  grandTotal: number;
  count: number;
}

export interface GstRateBucket {
  gstRate: number;
  taxable: number;
  cgst: number;
  sgst: number;
  igst: number;
  totalTax: number;
}

export interface HsnFilingRow {
  hsn: string;
  gstRate: number;
  qty: number;
  taxable: number;
  cgst: number;
  sgst: number;
  igst: number;
  totalTax: number;
}

export interface B2cSummaryRow {
  placeOfSupply: string;
  gstRate: number;
  taxable: number;
  cgst: number;
  sgst: number;
  igst: number;
  totalTax: number;
}

export interface AuditorGstStatement {
  periodKey: string; // YYYY-MM or 'custom'
  periodLabel: string;
  fromDate: string;
  toDate: string;
  b2bInvoices: SaleInvoice[];
  b2cInvoices: SaleInvoice[];
  creditNotes: SaleInvoice[];
  purchaseBills: PurchaseBill[];
  outwardB2b: TaxAmounts;
  outwardB2c: TaxAmounts;
  outwardCreditNotes: TaxAmounts;
  outwardNet: TaxAmounts;
  inwardItc: TaxAmounts;
  netCurrentMonth: {
    cgst: number;
    sgst: number;
    igst: number;
    total: number;
  };
  priorItcCarryForward: {
    cgst: number;
    sgst: number;
    igst: number;
    total: number;
  };
  finalPayableAfterPriorItc: {
    cgst: number;
    sgst: number;
    igst: number;
    total: number;
  };
  outwardByRate: GstRateBucket[];
  inwardByRate: GstRateBucket[];
  b2cSummaryRows: B2cSummaryRow[];
  hsnRows: HsnFilingRow[];
}

function emptyTaxAmounts(): TaxAmounts {
  return {
    taxable: 0,
    cgst: 0,
    sgst: 0,
    igst: 0,
    totalTax: 0,
    grandTotal: 0,
    count: 0,
  };
}

function addSaleToAmounts(acc: TaxAmounts, inv: SaleInvoice, sign = 1) {
  const tax = inv.cgstTotal + inv.sgstTotal + inv.igstTotal;
  acc.taxable = +(acc.taxable + sign * inv.taxableTotal).toFixed(2);
  acc.cgst = +(acc.cgst + sign * inv.cgstTotal).toFixed(2);
  acc.sgst = +(acc.sgst + sign * inv.sgstTotal).toFixed(2);
  acc.igst = +(acc.igst + sign * inv.igstTotal).toFixed(2);
  acc.totalTax = +(acc.totalTax + sign * tax).toFixed(2);
  acc.grandTotal = +(acc.grandTotal + sign * inv.grandTotal).toFixed(2);
  acc.count += 1;
}

export function formatMonthTitle(yyyyMm: string): string {
  const parts = yyyyMm.split('-');
  if (parts.length !== 2) return yyyyMm;
  const d = new Date(Number(parts[0]), Number(parts[1]) - 1, 1);
  if (Number.isNaN(d.getTime())) return yyyyMm;
  return d.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
}

export function getMonthDateBounds(yyyyMm: string): { fromDate: string; toDate: string } {
  const [yStr, mStr] = yyyyMm.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  if (!y || !m) {
    const now = new Date();
    const cy = now.getFullYear();
    const cm = now.getMonth() + 1;
    const last = new Date(cy, cm, 0).getDate();
    return {
      fromDate: `${cy}-${String(cm).padStart(2, '0')}-01`,
      toDate: `${cy}-${String(cm).padStart(2, '0')}-${String(last).padStart(2, '0')}`,
    };
  }
  const last = new Date(y, m, 0).getDate();
  return {
    fromDate: `${y}-${String(m).padStart(2, '0')}-01`,
    toDate: `${y}-${String(m).padStart(2, '0')}-${String(last).padStart(2, '0')}`,
  };
}

export function buildAuditorGstStatement(
  db: ErpDatabase,
  options: {
    mode: 'month' | 'custom';
    monthKey: string;
    fromDate?: string;
    toDate?: string;
  }
): AuditorGstStatement {
  const bounds =
    options.mode === 'month'
      ? getMonthDateBounds(options.monthKey)
      : {
          fromDate: options.fromDate || getMonthDateBounds(options.monthKey).fromDate,
          toDate: options.toDate || getMonthDateBounds(options.monthKey).toDate,
        };

  const fromDate = bounds.fromDate <= bounds.toDate ? bounds.fromDate : bounds.toDate;
  const toDate = bounds.fromDate <= bounds.toDate ? bounds.toDate : bounds.fromDate;

  const periodLabel =
    options.mode === 'month'
      ? formatMonthTitle(options.monthKey)
      : `${fromDate} to ${toDate}`;

  const periodSales = [...db.sales]
    .filter((s) => s.date >= fromDate && s.date <= toDate)
    .sort((a, b) => a.date.localeCompare(b.date) || a.invoiceNo.localeCompare(b.invoiceNo));

  const periodPurchases = [...db.purchases]
    .filter((p) => p.date >= fromDate && p.date <= toDate)
    .sort((a, b) => a.date.localeCompare(b.date) || a.supplierBillNo.localeCompare(b.supplierBillNo));

  const b2bInvoices: SaleInvoice[] = [];
  const b2cInvoices: SaleInvoice[] = [];
  const creditNotes: SaleInvoice[] = [];

  const outwardB2b = emptyTaxAmounts();
  const outwardB2c = emptyTaxAmounts();
  const outwardCreditNotes = emptyTaxAmounts();
  const outwardNet = emptyTaxAmounts();
  const inwardItc = emptyTaxAmounts();

  const outRateMap = new Map<number, GstRateBucket>();
  const inRateMap = new Map<number, GstRateBucket>();
  const b2cSummaryMap = new Map<string, B2cSummaryRow>();
  const hsnMap = new Map<string, HsnFilingRow>();

  for (const inv of periodSales) {
    const isCn = inv.billType === 'credit-note';
    const hasGstin = Boolean(inv.partyGstin && inv.partyGstin.trim().length >= 15);
    const sign = isCn ? -1 : 1;

    if (isCn) {
      creditNotes.push(inv);
      addSaleToAmounts(outwardCreditNotes, inv, 1);
    } else if (hasGstin) {
      b2bInvoices.push(inv);
      addSaleToAmounts(outwardB2b, inv, 1);
    } else {
      b2cInvoices.push(inv);
      addSaleToAmounts(outwardB2c, inv, 1);
    }
    addSaleToAmounts(outwardNet, inv, sign);

    const pos = getIndianStateLabel(inv.partyStateCode || db.company.stateCode || '33');

    for (const l of inv.lines) {
      const rate = Number(l.gstRate) || 0;
      const lineTax = +(l.cgstAmount + l.sgstAmount + l.igstAmount).toFixed(2);

      // Slab summary (Net of Credit Notes)
      const rb = outRateMap.get(rate) ?? {
        gstRate: rate,
        taxable: 0,
        cgst: 0,
        sgst: 0,
        igst: 0,
        totalTax: 0,
      };
      rb.taxable = +(rb.taxable + sign * l.taxableAmount).toFixed(2);
      rb.cgst = +(rb.cgst + sign * l.cgstAmount).toFixed(2);
      rb.sgst = +(rb.sgst + sign * l.sgstAmount).toFixed(2);
      rb.igst = +(rb.igst + sign * l.igstAmount).toFixed(2);
      rb.totalTax = +(rb.totalTax + sign * lineTax).toFixed(2);
      outRateMap.set(rate, rb);

      // B2C summary (Place of supply + GST rate for non-credit-note unregistered supplies)
      if (!isCn && !hasGstin) {
        const b2cKey = `${pos}_${rate}`;
        const b2cRow = b2cSummaryMap.get(b2cKey) ?? {
          placeOfSupply: pos,
          gstRate: rate,
          taxable: 0,
          cgst: 0,
          sgst: 0,
          igst: 0,
          totalTax: 0,
        };
        b2cRow.taxable = +(b2cRow.taxable + l.taxableAmount).toFixed(2);
        b2cRow.cgst = +(b2cRow.cgst + l.cgstAmount).toFixed(2);
        b2cRow.sgst = +(b2cRow.sgst + l.sgstAmount).toFixed(2);
        b2cRow.igst = +(b2cRow.igst + l.igstAmount).toFixed(2);
        b2cRow.totalTax = +(b2cRow.totalTax + lineTax).toFixed(2);
        b2cSummaryMap.set(b2cKey, b2cRow);
      }

      // HSN Table 12 summary (Net of Credit Notes)
      const hsnKey = `${l.hsn || '30049099'}_${rate}`;
      const hr = hsnMap.get(hsnKey) ?? {
        hsn: l.hsn || '30049099',
        gstRate: rate,
        qty: 0,
        taxable: 0,
        cgst: 0,
        sgst: 0,
        igst: 0,
        totalTax: 0,
      };
      hr.qty += sign * l.qty;
      hr.taxable = +(hr.taxable + sign * l.taxableAmount).toFixed(2);
      hr.cgst = +(hr.cgst + sign * l.cgstAmount).toFixed(2);
      hr.sgst = +(hr.sgst + sign * l.sgstAmount).toFixed(2);
      hr.igst = +(hr.igst + sign * l.igstAmount).toFixed(2);
      hr.totalTax = +(hr.totalTax + sign * lineTax).toFixed(2);
      hsnMap.set(hsnKey, hr);
    }
  }

  for (const p of periodPurchases) {
    const tax = +(p.cgstTotal + p.sgstTotal + p.igstTotal).toFixed(2);
    inwardItc.taxable = +(inwardItc.taxable + p.taxableTotal).toFixed(2);
    inwardItc.cgst = +(inwardItc.cgst + p.cgstTotal).toFixed(2);
    inwardItc.sgst = +(inwardItc.sgst + p.sgstTotal).toFixed(2);
    inwardItc.igst = +(inwardItc.igst + p.igstTotal).toFixed(2);
    inwardItc.totalTax = +(inwardItc.totalTax + tax).toFixed(2);
    inwardItc.grandTotal = +(inwardItc.grandTotal + p.grandTotal).toFixed(2);
    inwardItc.count += 1;

    for (const l of p.lines) {
      const rate = Number(l.gstRate) || 0;
      const lineTax = +(l.cgstAmount + l.sgstAmount + l.igstAmount).toFixed(2);
      const rb = inRateMap.get(rate) ?? {
        gstRate: rate,
        taxable: 0,
        cgst: 0,
        sgst: 0,
        igst: 0,
        totalTax: 0,
      };
      rb.taxable = +(rb.taxable + l.taxableAmount).toFixed(2);
      rb.cgst = +(rb.cgst + l.cgstAmount).toFixed(2);
      rb.sgst = +(rb.sgst + l.sgstAmount).toFixed(2);
      rb.igst = +(rb.igst + l.igstAmount).toFixed(2);
      rb.totalTax = +(rb.totalTax + lineTax).toFixed(2);
      inRateMap.set(rate, rb);
    }
  }

  const netCurrentMonth = {
    cgst: +(outwardNet.cgst - inwardItc.cgst).toFixed(2),
    sgst: +(outwardNet.sgst - inwardItc.sgst).toFixed(2),
    igst: +(outwardNet.igst - inwardItc.igst).toFixed(2),
    total: +(outwardNet.totalTax - inwardItc.totalTax).toFixed(2),
  };

  // Compute carried-forward ITC credit strictly before `fromDate`
  let priorInCgst = 0;
  let priorInSgst = 0;
  let priorInIgst = 0;
  for (const p of db.purchases) {
    if (p.date < fromDate) {
      priorInCgst += p.cgstTotal;
      priorInSgst += p.sgstTotal;
      priorInIgst += p.igstTotal;
    }
  }
  let priorOutCgst = 0;
  let priorOutSgst = 0;
  let priorOutIgst = 0;
  for (const s of db.sales) {
    if (s.date < fromDate) {
      const sign = s.billType === 'credit-note' ? -1 : 1;
      priorOutCgst += sign * s.cgstTotal;
      priorOutSgst += sign * s.sgstTotal;
      priorOutIgst += sign * s.igstTotal;
    }
  }

  // Only positive unused excess ITC carries forward as credit
  const priorCgstCredit = Math.max(0, +(priorInCgst - priorOutCgst).toFixed(2));
  const priorSgstCredit = Math.max(0, +(priorInSgst - priorOutSgst).toFixed(2));
  const priorIgstCredit = Math.max(0, +(priorInIgst - priorOutIgst).toFixed(2));
  const priorTotalCredit = Math.max(
    0,
    +(priorInCgst + priorInSgst + priorInIgst - (priorOutCgst + priorOutSgst + priorOutIgst)).toFixed(2)
  );

  const finalPayableAfterPriorItc = {
    cgst: +(netCurrentMonth.cgst - priorCgstCredit).toFixed(2),
    sgst: +(netCurrentMonth.sgst - priorSgstCredit).toFixed(2),
    igst: +(netCurrentMonth.igst - priorIgstCredit).toFixed(2),
    total: +(netCurrentMonth.total - priorTotalCredit).toFixed(2),
  };

  return {
    periodKey: options.mode === 'month' ? options.monthKey : 'custom',
    periodLabel,
    fromDate,
    toDate,
    b2bInvoices,
    b2cInvoices,
    creditNotes,
    purchaseBills: periodPurchases,
    outwardB2b,
    outwardB2c,
    outwardCreditNotes,
    outwardNet,
    inwardItc,
    netCurrentMonth,
    priorItcCarryForward: {
      cgst: priorCgstCredit,
      sgst: priorSgstCredit,
      igst: priorIgstCredit,
      total: priorTotalCredit,
    },
    finalPayableAfterPriorItc,
    outwardByRate: Array.from(outRateMap.values()).sort((a, b) => a.gstRate - b.gstRate),
    inwardByRate: Array.from(inRateMap.values()).sort((a, b) => a.gstRate - b.gstRate),
    b2cSummaryRows: Array.from(b2cSummaryMap.values()).sort(
      (a, b) => a.placeOfSupply.localeCompare(b.placeOfSupply) || a.gstRate - b.gstRate
    ),
    hsnRows: Array.from(hsnMap.values()).sort((a, b) => b.taxable - a.taxable),
  };
}
