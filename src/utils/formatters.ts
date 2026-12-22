import { Batch, CompanyProfile, Item, Party, PurchaseBill, SaleInvoice, LedgerVoucher, StockWriteOff } from '../types/erp';

export function formatINR(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(safe);
}

export function formatNumber(val: number): string {
  const safe = Number.isFinite(val) ? val : 0;
  return new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(safe);
}

export function formatDateDisplay(isoDate: string): string {
  if (!isoDate) return '-';
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}-${parts[1]}-${parts[0]}`;
}

export function formatExpiryDisplay(yyyyMm: string): string {
  if (!yyyyMm) return '-';
  const parts = yyyyMm.split('-');
  if (parts.length !== 2) return yyyyMm;
  return `${parts[1]}/${parts[0].slice(2)}`;
}

export type ExpiryStatus = 'expired' | 'near-expiry' | 'ok';

export function getExpiryStatus(yyyyMm: string, referenceDate = new Date()): ExpiryStatus {
  if (!yyyyMm || !yyyyMm.includes('-')) return 'ok';
  const [yStr, mStr] = yyyyMm.split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  if (!year || !month) return 'ok';

  // End of expiry month
  const expDate = new Date(year, month, 0, 23, 59, 59);
  const diffDays = Math.floor((expDate.getTime() - referenceDate.getTime()) / (1000 * 60 * 60 * 24));
  if (diffDays < 0) return 'expired';
  if (diffDays <= 90) return 'near-expiry';
  return 'ok';
}

export function getBatchClosingStock(batch: Batch): number {
  return (Number(batch.qty) || 0) + (Number(batch.freeQty) || 0);
}

export function getItemTotalStock(item: Item): number {
  return item.batches.reduce((sum, b) => sum + getBatchClosingStock(b), 0);
}

export function getItemClosingStock(item: Item): number {
  return item.batches.reduce((sum, b) => sum + getBatchClosingStock(b), 0);
}

export function getItemPurchasedStock(item: Item): number {
  return item.batches.reduce((sum, b) => sum + (Number(b.qty) || 0), 0);
}

export function getItemFreeStock(item: Item): number {
  return item.batches.reduce((sum, b) => sum + (Number(b.freeQty) || 0), 0);
}

export function getItemSaleableStock(item: Item): number {
  return getItemClosingStock(item);
}

export function sanitizeDecimalInput(raw: string): string {
  const cleaned = raw.replace(/[^0-9.]/g, '');
  const dotIdx = cleaned.indexOf('.');
  let normalized =
    dotIdx >= 0
      ? cleaned.slice(0, dotIdx + 1) + cleaned.slice(dotIdx + 1).replace(/\./g, '')
      : cleaned;
  // Remove leading zeros like "0200" -> "200", while preserving "0" and "0.xx"
  if (normalized.length > 1 && normalized.startsWith('0') && normalized[1] !== '.') {
    normalized = normalized.replace(/^0+/, '') || '0';
  }
  return normalized;
}

export function sanitizeIntInput(raw: string): string {
  const cleaned = raw.replace(/[^0-9]/g, '');
  if (cleaned.length > 1 && cleaned.startsWith('0')) {
    return cleaned.replace(/^0+/, '') || '0';
  }
  return cleaned;
}

export function getBatchValuation(batch: Batch): { ptrVal: number; purchaseVal: number; mrpVal: number } {
  return {
    ptrVal: batch.qty * batch.ptr,
    purchaseVal: batch.qty * batch.purchaseRate,
    mrpVal: batch.qty * batch.mrp,
  };
}

export function extractStateCodeFromGstin(gstin: string): string {
  const clean = gstin.trim();
  if (clean.length >= 2 && /^\d{2}/.test(clean)) {
    return clean.slice(0, 2);
  }
  return '33'; // Default Tamil Nadu
}

const INDIAN_GST_STATES: Record<string, string> = {
  '01': 'JAMMU & KASHMIR',
  '02': 'HIMACHAL PRADESH',
  '03': 'PUNJAB',
  '04': 'CHANDIGARH',
  '05': 'UTTARAKHAND',
  '06': 'HARYANA',
  '07': 'DELHI',
  '08': 'RAJASTHAN',
  '09': 'UTTAR PRADESH',
  '10': 'BIHAR',
  '11': 'SIKKIM',
  '12': 'ARUNACHAL PRADESH',
  '13': 'NAGALAND',
  '14': 'MANIPUR',
  '15': 'MIZORAM',
  '16': 'TRIPURA',
  '17': 'MEGHALAYA',
  '18': 'ASSAM',
  '19': 'WEST BENGAL',
  '20': 'JHARKHAND',
  '21': 'ODISHA',
  '22': 'CHHATTISGARH',
  '23': 'MADHYA PRADESH',
  '24': 'GUJARAT',
  '26': 'DADRA & NAGAR HAVELI',
  '27': 'MAHARASHTRA',
  '29': 'KARNATAKA',
  '30': 'GOA',
  '31': 'LAKSHADWEEP',
  '32': 'KERALA',
  '33': 'TAMIL NADU',
  '34': 'PUDUCHERRY',
  '35': 'ANDAMAN & NICOBAR',
  '36': 'TELANGANA',
  '37': 'ANDHRA PRADESH',
  '38': 'LADAKH',
};

export function getIndianStateLabel(stateCode: string): string {
  const code = (stateCode || '33').trim().padStart(2, '0');
  const name = INDIAN_GST_STATES[code];
  return name ? `${code}-${name}` : code;
}

export function extractPanFromGstin(gstin?: string): string {
  const clean = (gstin || '').trim().toUpperCase();
  if (clean.length === 15) {
    return clean.slice(2, 12);
  }
  return '';
}

export interface GstSlabSummaryRow {
  rate: number;
  label: string;
  taxable: number;
  cgstPct: number;
  cgstAmt: number;
  sgstPct: number;
  sgstAmt: number;
  igstAmt: number;
  totalGstAmt: number;
}

export function computeGstSlabSummary(invoice: SaleInvoice): GstSlabSummaryRow[] {
  const hasZeroRate = invoice.lines.some((l) => Number(l.gstRate) === 0);
  const rates = hasZeroRate ? [0, 5, 12, 18, 28] : [5, 12, 18, 28];
  const map = new Map<number, GstSlabSummaryRow>();
  const isInterState = Boolean(invoice.isInterState);

  for (const r of rates) {
    map.set(r, {
      rate: r,
      label: `GST  ${r.toFixed(2)}%`,
      taxable: 0,
      cgstPct: +(r / 2).toFixed(1),
      cgstAmt: 0,
      sgstPct: +(r / 2).toFixed(1),
      sgstAmt: 0,
      igstAmt: 0,
      totalGstAmt: 0,
    });
  }

  for (const l of invoice.lines) {
    const r = Number(l.gstRate) || 0;
    const halfPct = +(r / 2).toFixed(1);
    const taxable = Number(l.taxableAmount) || 0;
    const igst = Number(l.igstAmount) || 0;
    let cgst = Number(l.cgstAmount) || 0;
    let sgst = Number(l.sgstAmount) || 0;

    if (!isInterState && taxable > 0 && r > 0 && cgst === 0 && sgst === 0 && igst === 0) {
      cgst = +(taxable * (halfPct / 100)).toFixed(2);
      sgst = +(taxable * (halfPct / 100)).toFixed(2);
    }

    const row = map.get(r) ?? {
      rate: r,
      label: `GST  ${r.toFixed(2)}%`,
      taxable: 0,
      cgstPct: halfPct,
      cgstAmt: 0,
      sgstPct: halfPct,
      sgstAmt: 0,
      igstAmt: 0,
      totalGstAmt: 0,
    };
    row.taxable = +(row.taxable + taxable).toFixed(2);
    row.cgstAmt = +(row.cgstAmt + cgst).toFixed(2);
    row.sgstAmt = +(row.sgstAmt + sgst).toFixed(2);
    row.igstAmt = +(row.igstAmt + igst).toFixed(2);
    map.set(r, row);
  }

  for (const row of map.values()) {
    if (!isInterState && row.taxable > 0 && row.rate > 0 && row.cgstAmt === 0 && row.sgstAmt === 0 && row.igstAmt === 0) {
      row.cgstAmt = +(row.taxable * (row.cgstPct / 100)).toFixed(2);
      row.sgstAmt = +(row.taxable * (row.sgstPct / 100)).toFixed(2);
    }
    row.totalGstAmt = +(row.cgstAmt + row.sgstAmt + row.igstAmt).toFixed(2);
  }

  return Array.from(map.values()).sort((a, b) => a.rate - b.rate);
}

/**
 * Standard Indian Pharma PTR formula:
 * - Excl. GST mode (standard wholesale): PTR = (MRP / (1 + GST/100)) * (1 - marginPct/100)
 * - Flat MRP mode: PTR = MRP * (1 - marginPct/100)
 */
export function calculateAutoPtr(
  mrp: number,
  gstRate: number,
  marginPct: number,
  excludeGst = true
): number {
  const safeMrp = Math.max(0, Number(mrp) || 0);
  const safeMargin = Math.max(0, Math.min(90, Number(marginPct) || 0));
  if (safeMrp === 0) return 0;
  const base = excludeGst ? safeMrp / (1 + (Number(gstRate) || 0) / 100) : safeMrp;
  return +(base * (1 - safeMargin / 100)).toFixed(2);
}

export function buildUpiPaymentString(
  company: CompanyProfile,
  amount?: number,
  invoiceNo?: string
): string {
  const pa = encodeURIComponent((company.upiId || '').trim() || `${company.phone}@upi`);
  const pn = encodeURIComponent(company.name || 'KARAN LIFE CARE');
  const tn = encodeURIComponent(invoiceNo ? `Inv ${invoiceNo}` : 'Medicine Bill Payment');
  const amPart = amount && amount > 0 ? `&am=${amount.toFixed(2)}` : '';
  return `upi://pay?pa=${pa}&pn=${pn}${amPart}&cu=INR&tn=${tn}`;
}

export function buildWhatsAppShareUrl(
  invoice: SaleInvoice,
  company: CompanyProfile,
  customerPhone?: string
): string {
  const lineSummary = invoice.lines
    .slice(0, 12)
    .map(
      (l, i) =>
        `${i + 1}. ${l.itemName} (${l.qty}${l.freeQty ? `+${l.freeQty}F` : ''}) - Rs.${l.totalAmount.toFixed(2)}`
    )
    .join('\n');

  const moreLines =
    invoice.lines.length > 12 ? `\n...and ${invoice.lines.length - 12} more item(s)` : '';

  const text = [
    `*${company.name}*`,
    `GSTIN: ${company.gstin} | DL: ${company.dlNo1}`,
    `--------------------------------`,
    `*Invoice:* ${invoice.invoiceNo}`,
    `*Date:* ${formatDateDisplay(invoice.date)}`,
    `*Customer:* ${invoice.partyName}`,
    `--------------------------------`,
    lineSummary + moreLines,
    `--------------------------------`,
    `Taxable: ${formatINR(invoice.taxableTotal)}`,
    `GST: ${formatINR(invoice.cgstTotal + invoice.sgstTotal + invoice.igstTotal)}`,
    `*Grand Total: ${formatINR(invoice.grandTotal)}* (${invoice.paymentMode})`,
    company.upiId ? `UPI Pay: ${company.upiId}` : '',
    `Contact: ${company.phone}`,
  ]
    .filter(Boolean)
    .join('\n');

  const digits = (customerPhone || invoice.partyPhone || '').replace(/\D/g, '');
  const phonePrefix =
    digits.length === 10 ? `91${digits}` : digits.length >= 11 ? digits : '';

  const encoded = encodeURIComponent(text);
  return phonePrefix
    ? `https://wa.me/${phonePrefix}?text=${encoded}`
    : `https://wa.me/?text=${encoded}`;
}

export function computePartyBalance(
  party: Party,
  sales: SaleInvoice[],
  purchases: PurchaseBill[],
  vouchers: LedgerVoucher[]
): number {
  if (party.type === 'customer') {
    const billed = sales
      .filter((s) => s.partyId === party.id)
      .reduce((sum, s) => {
        if (s.billType === 'credit-note') return sum - s.grandTotal;
        return sum + (s.grandTotal - s.paidAmount);
      }, 0);
    const receipts = vouchers
      .filter((v) => v.partyId === party.id && v.type === 'receipt')
      .reduce((sum, v) => sum + v.amount, 0);
    return party.openingBalance + billed - receipts;
  } else {
    const purchased = purchases
      .filter((p) => p.partyId === party.id)
      .reduce((sum, p) => sum + (p.grandTotal - p.paidAmount), 0);
    const payments = vouchers
      .filter((v) => v.partyId === party.id && v.type === 'payment')
      .reduce((sum, v) => sum + v.amount, 0);
    return party.openingBalance + purchased - payments;
  }
}

export type EffectivePaymentStatus = 'paid' | 'partial' | 'credit';

export interface BillPaymentSummary {
  billPaid: number;
  voucherPaid: number;
  totalPaid: number;
  dueAmount: number;
  status: EffectivePaymentStatus;
  linkedVouchers: LedgerVoucher[];
}

export function getSaleBillPaymentSummary(
  invoice: SaleInvoice,
  vouchers: LedgerVoucher[]
): BillPaymentSummary {
  const linkedVouchers = vouchers.filter(
    (v) =>
      v.type === 'receipt' &&
      (v.linkedBillId === invoice.id ||
        (!v.linkedBillId &&
          v.linkedBillKind === 'sale' &&
          v.linkedBillNo &&
          v.linkedBillNo === invoice.invoiceNo &&
          v.partyId === invoice.partyId))
  );

  if (invoice.billType === 'credit-note') {
    return {
      billPaid: invoice.grandTotal,
      voucherPaid: 0,
      totalPaid: invoice.grandTotal,
      dueAmount: 0,
      status: 'paid',
      linkedVouchers,
    };
  }

  const billPaid = Math.max(0, Number(invoice.paidAmount) || 0);
  const voucherPaid = +linkedVouchers
    .reduce((sum, v) => sum + (Number(v.amount) || 0), 0)
    .toFixed(2);
  const rawTotalPaid = +(billPaid + voucherPaid).toFixed(2);
  const totalPaid = Math.min(invoice.grandTotal, rawTotalPaid);
  const dueAmount = +Math.max(0, invoice.grandTotal - rawTotalPaid).toFixed(2);

  let status: EffectivePaymentStatus = 'credit';
  if (invoice.grandTotal <= 0 || dueAmount <= 0.01) {
    status = 'paid';
  } else if (rawTotalPaid > 0.01) {
    status = 'partial';
  }

  return {
    billPaid,
    voucherPaid,
    totalPaid,
    dueAmount,
    status,
    linkedVouchers,
  };
}

export function getPurchaseBillPaymentSummary(
  bill: PurchaseBill,
  vouchers: LedgerVoucher[]
): BillPaymentSummary {
  const linkedVouchers = vouchers.filter(
    (v) =>
      v.type === 'payment' &&
      (v.linkedBillId === bill.id ||
        (!v.linkedBillId &&
          v.linkedBillKind === 'purchase' &&
          v.linkedBillNo &&
          v.linkedBillNo === bill.supplierBillNo &&
          v.partyId === bill.partyId))
  );

  const billPaid = Math.max(0, Number(bill.paidAmount) || 0);
  const voucherPaid = +linkedVouchers
    .reduce((sum, v) => sum + (Number(v.amount) || 0), 0)
    .toFixed(2);
  const rawTotalPaid = +(billPaid + voucherPaid).toFixed(2);
  const totalPaid = Math.min(bill.grandTotal, rawTotalPaid);
  const dueAmount = +Math.max(0, bill.grandTotal - rawTotalPaid).toFixed(2);

  let status: EffectivePaymentStatus = 'credit';
  if (bill.grandTotal <= 0 || dueAmount <= 0.01) {
    status = 'paid';
  } else if (rawTotalPaid > 0.01) {
    status = 'partial';
  }

  return {
    billPaid,
    voucherPaid,
    totalPaid,
    dueAmount,
    status,
    linkedVouchers,
  };
}

/**
 * Increments a formatted invoice/voucher number preserving prefix & zero-padding.
 * Example: "INV-2026/049" -> "INV-2026/050", "KLC/26-27/105" -> "KLC/26-27/106".
 */
export function incrementFormattedNumber(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return '';
  const match = trimmed.match(/^(.*?)(\d+)$/);
  if (!match) {
    return `${trimmed}-1`;
  }
  const [, prefix, digits] = match;
  const nextNum = parseInt(digits, 10) + 1;
  return `${prefix}${String(nextNum).padStart(digits.length, '0')}`;
}

/**
 * Two-way Auto/Manual sequential invoice number generator.
 * - If a custom seed is provided (from Manual mode), uses it if unused, or continues sequentially from it.
 * - Otherwise inspects the most recently created invoice in the same bill group (credit-note vs regular):
 *   if the user previously saved a custom manual number (e.g. "INV/2026/050"), Auto mode automatically
 *   continues sequentially with that same prefix and padding ("INV/2026/051").
 */
export function computeNextSequentialInvoiceNo(
  sales: SaleInvoice[],
  billType: SaleInvoice['billType'],
  customSeed?: string | null
): string {
  const isCreditNote = billType === 'credit-note';
  const defaultPrefix = isCreditNote ? 'CN/26-27/' : 'KLC/26-27/';
  const existingSet = new Set(sales.map((s) => s.invoiceNo.trim().toUpperCase()));

  const resolveNextForPattern = (sample: string, allowSampleItself: boolean): string => {
    const trimmed = sample.trim();
    const match = trimmed.match(/^(.*?)(\d+)$/);
    if (!match) {
      if (allowSampleItself && !existingSet.has(trimmed.toUpperCase())) return trimmed;
      let suffix = 1;
      while (existingSet.has(`${trimmed}-${suffix}`.toUpperCase())) suffix += 1;
      return `${trimmed}-${suffix}`;
    }

    const [, prefix, digits] = match;
    const padLen = digits.length;
    const seedNum = parseInt(digits, 10);

    if (allowSampleItself && !existingSet.has(trimmed.toUpperCase())) {
      return trimmed;
    }

    // Find highest sequence number sharing this exact prefix
    let maxSeq = Number.isFinite(seedNum) ? seedNum : 0;
    for (const s of sales) {
      if (s.invoiceNo.toUpperCase().startsWith(prefix.toUpperCase())) {
        const tail = s.invoiceNo.slice(prefix.length);
        if (/^\d+$/.test(tail)) {
          const parsed = parseInt(tail, 10);
          if (Number.isFinite(parsed) && parsed > maxSeq) {
            maxSeq = parsed;
          }
        }
      }
    }

    let candidateNum = maxSeq + 1;
    let candidate = `${prefix}${String(candidateNum).padStart(padLen, '0')}`;
    while (existingSet.has(candidate.toUpperCase())) {
      candidateNum += 1;
      candidate = `${prefix}${String(candidateNum).padStart(padLen, '0')}`;
    }
    return candidate;
  };

  if (customSeed && customSeed.trim()) {
    return resolveNextForPattern(customSeed.trim(), true);
  }

  const sameGroup = sales
    .filter((s) => (isCreditNote ? s.billType === 'credit-note' : s.billType !== 'credit-note'))
    .sort(
      (a, b) =>
        (b.createdAt || '').localeCompare(a.createdAt || '') ||
        b.date.localeCompare(a.date)
    );

  if (sameGroup.length > 0 && sameGroup[0].invoiceNo.trim()) {
    return resolveNextForPattern(sameGroup[0].invoiceNo.trim(), false);
  }

  return `${defaultPrefix}001`;
}

export function generateNextVoucherNo(
  vouchers: LedgerVoucher[],
  type: LedgerVoucher['type']
): string {
  const prefix = type === 'receipt' ? 'RCPT/26-27/' : 'PAY/26-27/';
  const maxSeq = vouchers
    .filter((v) => v.type === type)
    .reduce((max, v) => {
      const match = v.voucherNo.match(/(\d+)$/);
      const num = match ? parseInt(match[1], 10) : 0;
      return Math.max(max, Number.isFinite(num) ? num : 0);
    }, 0);
  return `${prefix}${String(maxSeq + 1).padStart(3, '0')}`;
}

export function generateNextWriteOffRefNo(writeOffs: StockWriteOff[]): string {
  const prefix = 'WO/26-27/';
  const maxSeq = writeOffs.reduce((max, w) => {
    const match = (w.refNo || '').match(/(\d+)$/);
    const num = match ? parseInt(match[1], 10) : 0;
    return Math.max(max, Number.isFinite(num) ? num : 0);
  }, 0);
  return `${prefix}${String(maxSeq + 1).padStart(3, '0')}`;
}

const ONES = [
  '',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
  'Eleven',
  'Twelve',
  'Thirteen',
  'Fourteen',
  'Fifteen',
  'Sixteen',
  'Seventeen',
  'Eighteen',
  'Nineteen',
];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function twoDigitsToWords(n: number): string {
  if (n < 20) return ONES[n];
  const t = Math.floor(n / 10);
  const o = n % 10;
  return `${TENS[t]}${o ? ' ' + ONES[o] : ''}`.trim();
}

function threeDigitsToWords(n: number): string {
  const h = Math.floor(n / 100);
  const rem = n % 100;
  let out = '';
  if (h > 0) out += `${ONES[h]} Hundred`;
  if (rem > 0) out += `${out ? ' ' : ''}${twoDigitsToWords(rem)}`;
  return out;
}

export function amountToIndianWords(amount: number): string {
  const safe = Math.max(0, Math.round(amount));
  if (safe === 0) return 'Rupees Zero Only';
  const crore = Math.floor(safe / 10000000);
  const lakh = Math.floor((safe % 10000000) / 100000);
  const thousand = Math.floor((safe % 100000) / 1000);
  const rest = safe % 1000;

  const parts: string[] = [];
  if (crore > 0) parts.push(`${twoDigitsToWords(crore)} Crore`);
  if (lakh > 0) parts.push(`${twoDigitsToWords(lakh)} Lakh`);
  if (thousand > 0) parts.push(`${twoDigitsToWords(thousand)} Thousand`);
  if (rest > 0) parts.push(threeDigitsToWords(rest));

  return `Rupees ${parts.join(' ')} Only`;
}

export function downloadCsvFile(filename: string, rows: Array<Array<string | number>>) {
  const csv = rows
    .map((row) =>
      row
        .map((cell) => {
          const s = String(cell ?? '');
          if (s.includes(',') || s.includes('"') || s.includes('\n')) {
            return `"${s.replace(/"/g, '""')}"`;
          }
          return s;
        })
        .join(',')
    )
    .join('\r\n');

  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function getTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function generateId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}
