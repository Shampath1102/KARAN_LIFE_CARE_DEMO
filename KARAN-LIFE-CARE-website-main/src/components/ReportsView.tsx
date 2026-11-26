import React, { useMemo, useState } from 'react';
import {
  FileCheck2,
  ArrowDownLeft,
  ArrowUpRight,
  Calendar,
  ChevronDown,
  ChevronRight,
  Download,
  FileText,
  Printer,
  Scale,
  Search,
} from 'lucide-react';
import {
  downloadAuditorGstFilingPdf,
} from '../services/auditorGstPdfExport';
import {
  buildAuditorGstStatement,
  formatMonthTitle,
  getMonthDateBounds,
} from '../services/auditorGstStatement';
import {
  downloadPurchaseBillPdf,
  downloadSaleInvoicePdf,
} from '../services/invoicePdfExport';
import { exportFullBackupPdf, exportFullCsvBundle } from '../services/pdfBackupExport';
import { ErpDatabase, PurchaseBill, SaleInvoice } from '../types/erp';
import {
  downloadCsvFile,
  formatDateDisplay,
  formatExpiryDisplay,
  formatINR,
  formatNumber,
  getBatchValuation,
  getTodayIso,
} from '../utils/formatters';

interface ReportsViewProps {
  db: ErpDatabase;
  onOpenA4Sheet?: (invoiceId: string) => void;
}

type ReportTab =
  | 'inward'
  | 'outward'
  | 'monthly-comparison'
  | 'auditor-statement'
  | 'hsn'
  | 'valuation';

interface MonthlyGstBucket {
  monthKey: string; // YYYY-MM
  monthLabel: string;
  purchaseCount: number;
  purchaseTaxable: number;
  inCgst: number;
  inSgst: number;
  inIgst: number;
  inTotalGst: number;
  purchaseGrandTotal: number;
  salesCount: number;
  creditNoteCount: number;
  salesTaxable: number;
  outCgst: number;
  outSgst: number;
  outIgst: number;
  outTotalGst: number;
  salesGrandTotal: number;
  netCgst: number;
  netSgst: number;
  netIgst: number;
  netGst: number; // positive = payable, negative = ITC credit
  cumulativeNetGst: number;
}

function formatMonthLabel(yyyyMm: string): string {
  const parts = yyyyMm.split('-');
  if (parts.length !== 2) return yyyyMm;
  const d = new Date(Number(parts[0]), Number(parts[1]) - 1, 1);
  if (Number.isNaN(d.getTime())) return yyyyMm;
  return d.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });
}

export const ReportsView: React.FC<ReportsViewProps> = ({ db, onOpenA4Sheet }) => {
  const [tab, setTab] = useState<ReportTab>('inward');

  // Stock Inward (Supplier Bill) filters
  const [inSearch, setInSearch] = useState('');
  const [inSupplierId, setInSupplierId] = useState('all');
  const [inMonth, setInMonth] = useState('all');
  const [inFromDate, setInFromDate] = useState('');
  const [inToDate, setInToDate] = useState('');
  const [inGroupMode, setInGroupMode] = useState<'supplier-wise' | 'invoice-wise'>('supplier-wise');
  const [expandedPurchaseIds, setExpandedPurchaseIds] = useState<Record<string, boolean>>({});

  // Stock Outward (Customer Bill) filters
  const [outSearch, setOutSearch] = useState('');
  const [outCustomerId, setOutCustomerId] = useState('all');
  const [outSupplyFilter, setOutSupplyFilter] = useState<'all' | 'b2b' | 'b2c' | 'credit-note'>('all');
  const [outMonth, setOutMonth] = useState('all');
  const [outFromDate, setOutFromDate] = useState('');
  const [outToDate, setOutToDate] = useState('');
  const [outGroupMode, setOutGroupMode] = useState<'customer-wise' | 'invoice-wise'>('customer-wise');
  const [expandedSaleIds, setExpandedSaleIds] = useState<Record<string, boolean>>({});

  // Monthly Comparison filters
  const [compMonthFilter, setCompMonthFilter] = useState('all');
  const [compSortDesc, setCompSortDesc] = useState(true);
  const [selectedDrillMonth, setSelectedDrillMonth] = useState<string>('');

  // Auditor GST Filing Statement filters
  const currentMonthKey = getTodayIso().slice(0, 7);
  const [auditorMode, setAuditorMode] = useState<'month' | 'custom'>('month');
  const [auditorMonth, setAuditorMonth] = useState<string>(currentMonthKey);
  const defaultAuditorBounds = getMonthDateBounds(currentMonthKey);
  const [auditorFromDate, setAuditorFromDate] = useState<string>(defaultAuditorBounds.fromDate);
  const [auditorToDate, setAuditorToDate] = useState<string>(defaultAuditorBounds.toDate);

  const suppliersList = useMemo(() => {
    const map = new Map<string, { id: string; name: string; gstin: string }>();
    for (const p of db.parties) {
      if (p.type === 'supplier') {
        map.set(p.id, { id: p.id, name: p.name, gstin: p.gstin });
      }
    }
    for (const b of db.purchases) {
      if (!map.has(b.partyId)) {
        map.set(b.partyId, { id: b.partyId, name: b.partyName, gstin: b.partyGstin });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [db.parties, db.purchases]);

  const customersList = useMemo(() => {
    const map = new Map<string, { id: string; name: string; gstin: string }>();
    for (const p of db.parties) {
      if (p.type === 'customer') {
        map.set(p.id, { id: p.id, name: p.name, gstin: p.gstin });
      }
    }
    for (const s of db.sales) {
      if (!map.has(s.partyId)) {
        map.set(s.partyId, { id: s.partyId, name: s.partyName, gstin: s.partyGstin });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [db.parties, db.sales]);

  const allMonths = useMemo(() => {
    const set = new Set<string>();
    for (const p of db.purchases) {
      if (p.date && p.date.length >= 7) set.add(p.date.slice(0, 7));
    }
    for (const s of db.sales) {
      if (s.date && s.date.length >= 7) set.add(s.date.slice(0, 7));
    }
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [db.purchases, db.sales]);

  const auditorMonthOptions = useMemo(() => {
    const set = new Set<string>([currentMonthKey, ...allMonths]);
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [allMonths, currentMonthKey]);

  const auditorStatement = useMemo(
    () =>
      buildAuditorGstStatement(db, {
        mode: auditorMode,
        monthKey: auditorMonth,
        fromDate: auditorFromDate,
        toDate: auditorToDate,
      }),
    [db, auditorMode, auditorMonth, auditorFromDate, auditorToDate]
  );

  // 1. STOCK INWARD (SUPPLIER PURCHASE BILLS)
  const filteredPurchases = useMemo(() => {
    const q = inSearch.trim().toLowerCase();
    return [...db.purchases]
      .filter((b) => {
        if (inSupplierId !== 'all' && b.partyId !== inSupplierId) return false;
        if (inMonth !== 'all' && !b.date.startsWith(inMonth)) return false;
        if (inFromDate && b.date < inFromDate) return false;
        if (inToDate && b.date > inToDate) return false;
        if (q) {
          const hit =
            b.entryNo.toLowerCase().includes(q) ||
            b.supplierBillNo.toLowerCase().includes(q) ||
            b.partyName.toLowerCase().includes(q) ||
            (b.partyGstin || '').toLowerCase().includes(q) ||
            b.lines.some((l) => l.itemName.toLowerCase().includes(q));
          if (!hit) return false;
        }
        return true;
      })
      .sort(
        (a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)
      );
  }, [db.purchases, inSupplierId, inMonth, inFromDate, inToDate, inSearch]);

  const inwardTotals = useMemo(() => {
    let taxable = 0;
    let cgst = 0;
    let sgst = 0;
    let igst = 0;
    let grand = 0;
    for (const b of filteredPurchases) {
      taxable += b.taxableTotal;
      cgst += b.cgstTotal;
      sgst += b.sgstTotal;
      igst += b.igstTotal;
      grand += b.grandTotal;
    }
    return {
      taxable,
      cgst,
      sgst,
      igst,
      totalGst: cgst + sgst + igst,
      grand,
    };
  }, [filteredPurchases]);

  const purchasesBySupplier = useMemo(() => {
    const map = new Map<
      string,
      {
        partyId: string;
        partyName: string;
        gstin: string;
        taxable: number;
        cgst: number;
        sgst: number;
        igst: number;
        totalGst: number;
        grandTotal: number;
        bills: PurchaseBill[];
      }
    >();
    for (const b of filteredPurchases) {
      const cur = map.get(b.partyId) ?? {
        partyId: b.partyId,
        partyName: b.partyName,
        gstin: b.partyGstin,
        taxable: 0,
        cgst: 0,
        sgst: 0,
        igst: 0,
        totalGst: 0,
        grandTotal: 0,
        bills: [],
      };
      cur.taxable += b.taxableTotal;
      cur.cgst += b.cgstTotal;
      cur.sgst += b.sgstTotal;
      cur.igst += b.igstTotal;
      cur.totalGst += b.cgstTotal + b.sgstTotal + b.igstTotal;
      cur.grandTotal += b.grandTotal;
      cur.bills.push(b);
      map.set(b.partyId, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.totalGst - a.totalGst || b.grandTotal - a.grandTotal);
  }, [filteredPurchases]);

  // 2. CUSTOMER BILLS (STOCK OUTWARD SALES BILLS)
  const filteredSales = useMemo(() => {
    const q = outSearch.trim().toLowerCase();
    return [...db.sales]
      .filter((s) => {
        if (outCustomerId !== 'all' && s.partyId !== outCustomerId) return false;
        if (outMonth !== 'all' && !s.date.startsWith(outMonth)) return false;
        if (outFromDate && s.date < outFromDate) return false;
        if (outToDate && s.date > outToDate) return false;
        if (outSupplyFilter === 'b2b') {
          if (s.billType === 'credit-note' || !(s.partyGstin && s.partyGstin.trim().length >= 15)) {
            return false;
          }
        } else if (outSupplyFilter === 'b2c') {
          if (s.billType === 'credit-note' || (s.partyGstin && s.partyGstin.trim().length >= 15)) {
            return false;
          }
        } else if (outSupplyFilter === 'credit-note') {
          if (s.billType !== 'credit-note') return false;
        }
        if (q) {
          const hit =
            s.invoiceNo.toLowerCase().includes(q) ||
            s.partyName.toLowerCase().includes(q) ||
            (s.partyGstin || '').toLowerCase().includes(q) ||
            s.lines.some((l) => l.itemName.toLowerCase().includes(q));
          if (!hit) return false;
        }
        return true;
      })
      .sort(
        (a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)
      );
  }, [db.sales, outCustomerId, outMonth, outFromDate, outToDate, outSupplyFilter, outSearch]);

  const outwardTotals = useMemo(() => {
    let taxable = 0;
    let cgst = 0;
    let sgst = 0;
    let igst = 0;
    let grand = 0;
    let b2bTaxable = 0;
    let b2bTax = 0;
    let b2cTaxable = 0;
    let b2cTax = 0;

    for (const s of filteredSales) {
      const sign = s.billType === 'credit-note' ? -1 : 1;
      const gst = s.cgstTotal + s.sgstTotal + s.igstTotal;
      taxable += sign * s.taxableTotal;
      cgst += sign * s.cgstTotal;
      sgst += sign * s.sgstTotal;
      igst += sign * s.igstTotal;
      grand += sign * s.grandTotal;
      if (s.partyGstin && s.partyGstin.trim().length >= 15) {
        b2bTaxable += sign * s.taxableTotal;
        b2bTax += sign * gst;
      } else {
        b2cTaxable += sign * s.taxableTotal;
        b2cTax += sign * gst;
      }
    }

    return {
      taxable,
      cgst,
      sgst,
      igst,
      totalGst: cgst + sgst + igst,
      grand,
      b2bTaxable,
      b2bTax,
      b2cTaxable,
      b2cTax,
    };
  }, [filteredSales]);

  const salesByCustomer = useMemo(() => {
    const map = new Map<
      string,
      {
        partyId: string;
        partyName: string;
        gstin: string;
        taxable: number;
        cgst: number;
        sgst: number;
        igst: number;
        totalGst: number;
        grandTotal: number;
        invoices: SaleInvoice[];
      }
    >();
    for (const s of filteredSales) {
      const sign = s.billType === 'credit-note' ? -1 : 1;
      const cur = map.get(s.partyId) ?? {
        partyId: s.partyId,
        partyName: s.partyName,
        gstin: s.partyGstin,
        taxable: 0,
        cgst: 0,
        sgst: 0,
        igst: 0,
        totalGst: 0,
        grandTotal: 0,
        invoices: [],
      };
      cur.taxable += sign * s.taxableTotal;
      cur.cgst += sign * s.cgstTotal;
      cur.sgst += sign * s.sgstTotal;
      cur.igst += sign * s.igstTotal;
      cur.totalGst += sign * (s.cgstTotal + s.sgstTotal + s.igstTotal);
      cur.grandTotal += sign * s.grandTotal;
      cur.invoices.push(s);
      map.set(s.partyId, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.totalGst - a.totalGst || b.grandTotal - a.grandTotal);
  }, [filteredSales]);

  // 3. MONTHLY GST RECEIVABLE (INPUT ITC PAID) VS GST PAYABLE (OUTPUT SALES) + TILL-DATE
  const monthlyComparisonData = useMemo(() => {
    const map = new Map<string, Omit<MonthlyGstBucket, 'cumulativeNetGst'>>();

    const ensureBucket = (monthKey: string) => {
      const existing = map.get(monthKey);
      if (existing) return existing;
      const fresh: Omit<MonthlyGstBucket, 'cumulativeNetGst'> = {
        monthKey,
        monthLabel: formatMonthLabel(monthKey),
        purchaseCount: 0,
        purchaseTaxable: 0,
        inCgst: 0,
        inSgst: 0,
        inIgst: 0,
        inTotalGst: 0,
        purchaseGrandTotal: 0,
        salesCount: 0,
        creditNoteCount: 0,
        salesTaxable: 0,
        outCgst: 0,
        outSgst: 0,
        outIgst: 0,
        outTotalGst: 0,
        salesGrandTotal: 0,
        netCgst: 0,
        netSgst: 0,
        netIgst: 0,
        netGst: 0,
      };
      map.set(monthKey, fresh);
      return fresh;
    };

    for (const p of db.purchases) {
      const mk = p.date?.slice(0, 7) || 'Unknown';
      const b = ensureBucket(mk);
      b.purchaseCount += 1;
      b.purchaseTaxable += p.taxableTotal;
      b.inCgst += p.cgstTotal;
      b.inSgst += p.sgstTotal;
      b.inIgst += p.igstTotal;
      b.inTotalGst += p.cgstTotal + p.sgstTotal + p.igstTotal;
      b.purchaseGrandTotal += p.grandTotal;
    }

    for (const s of db.sales) {
      const mk = s.date?.slice(0, 7) || 'Unknown';
      const b = ensureBucket(mk);
      const sign = s.billType === 'credit-note' ? -1 : 1;
      if (s.billType === 'credit-note') {
        b.creditNoteCount += 1;
      } else {
        b.salesCount += 1;
      }
      b.salesTaxable += sign * s.taxableTotal;
      b.outCgst += sign * s.cgstTotal;
      b.outSgst += sign * s.sgstTotal;
      b.outIgst += sign * s.igstTotal;
      b.outTotalGst += sign * (s.cgstTotal + s.sgstTotal + s.igstTotal);
      b.salesGrandTotal += sign * s.grandTotal;
    }

    const chronological = Array.from(map.values()).sort((a, b) =>
      a.monthKey.localeCompare(b.monthKey)
    );

    let runningNet = 0;
    const rows: MonthlyGstBucket[] = chronological.map((row) => {
      const netCgst = row.outCgst - row.inCgst;
      const netSgst = row.outSgst - row.inSgst;
      const netIgst = row.outIgst - row.inIgst;
      const netGst = row.outTotalGst - row.inTotalGst;
      runningNet += netGst;
      return {
        ...row,
        netCgst,
        netSgst,
        netIgst,
        netGst,
        cumulativeNetGst: runningNet,
      };
    });

    const tillDate = rows.reduce(
      (acc, r) => ({
        purchaseCount: acc.purchaseCount + r.purchaseCount,
        purchaseTaxable: acc.purchaseTaxable + r.purchaseTaxable,
        inCgst: acc.inCgst + r.inCgst,
        inSgst: acc.inSgst + r.inSgst,
        inIgst: acc.inIgst + r.inIgst,
        inTotalGst: acc.inTotalGst + r.inTotalGst,
        purchaseGrandTotal: acc.purchaseGrandTotal + r.purchaseGrandTotal,
        salesCount: acc.salesCount + r.salesCount,
        creditNoteCount: acc.creditNoteCount + r.creditNoteCount,
        salesTaxable: acc.salesTaxable + r.salesTaxable,
        outCgst: acc.outCgst + r.outCgst,
        outSgst: acc.outSgst + r.outSgst,
        outIgst: acc.outIgst + r.outIgst,
        outTotalGst: acc.outTotalGst + r.outTotalGst,
        salesGrandTotal: acc.salesGrandTotal + r.salesGrandTotal,
        netCgst: acc.netCgst + r.netCgst,
        netSgst: acc.netSgst + r.netSgst,
        netIgst: acc.netIgst + r.netIgst,
        netGst: acc.netGst + r.netGst,
      }),
      {
        purchaseCount: 0,
        purchaseTaxable: 0,
        inCgst: 0,
        inSgst: 0,
        inIgst: 0,
        inTotalGst: 0,
        purchaseGrandTotal: 0,
        salesCount: 0,
        creditNoteCount: 0,
        salesTaxable: 0,
        outCgst: 0,
        outSgst: 0,
        outIgst: 0,
        outTotalGst: 0,
        salesGrandTotal: 0,
        netCgst: 0,
        netSgst: 0,
        netIgst: 0,
        netGst: 0,
      }
    );

    return { rows, tillDate };
  }, [db.purchases, db.sales]);

  const visibleComparisonRows = useMemo(() => {
    const base =
      compMonthFilter === 'all'
        ? monthlyComparisonData.rows
        : monthlyComparisonData.rows.filter((r) => r.monthKey === compMonthFilter);
    return compSortDesc ? [...base].reverse() : base;
  }, [monthlyComparisonData.rows, compMonthFilter, compSortDesc]);

  const activeDrillMonthKey = useMemo(() => {
    if (compMonthFilter !== 'all') return compMonthFilter;
    if (selectedDrillMonth && monthlyComparisonData.rows.some((r) => r.monthKey === selectedDrillMonth)) {
      return selectedDrillMonth;
    }
    return monthlyComparisonData.rows[monthlyComparisonData.rows.length - 1]?.monthKey || '';
  }, [compMonthFilter, selectedDrillMonth, monthlyComparisonData.rows]);

  const drillMonthData = useMemo(() => {
    if (!activeDrillMonthKey) return null;
    const summary = monthlyComparisonData.rows.find((r) => r.monthKey === activeDrillMonthKey);
    if (!summary) return null;
    const purchases = db.purchases
      .filter((p) => p.date.startsWith(activeDrillMonthKey))
      .sort((a, b) => b.date.localeCompare(a.date));
    const sales = db.sales
      .filter((s) => s.date.startsWith(activeDrillMonthKey))
      .sort((a, b) => b.date.localeCompare(a.date));
    return { summary, purchases, sales };
  }, [activeDrillMonthKey, monthlyComparisonData.rows, db.purchases, db.sales]);

  // 4. HSN SUMMARY
  const hsnSummary = useMemo(() => {
    const map = new Map<
      string,
      {
        hsn: string;
        gstRate: number;
        qty: number;
        taxable: number;
        cgst: number;
        sgst: number;
        igst: number;
      }
    >();

    for (const inv of db.sales) {
      const sign = inv.billType === 'credit-note' ? -1 : 1;
      for (const l of inv.lines) {
        const key = `${l.hsn}_${l.gstRate}`;
        const cur = map.get(key) || {
          hsn: l.hsn,
          gstRate: l.gstRate,
          qty: 0,
          taxable: 0,
          cgst: 0,
          sgst: 0,
          igst: 0,
        };
        cur.qty += sign * l.qty;
        cur.taxable += sign * l.taxableAmount;
        cur.cgst += sign * l.cgstAmount;
        cur.sgst += sign * l.sgstAmount;
        cur.igst += sign * l.igstAmount;
        map.set(key, cur);
      }
    }
    return Array.from(map.values()).sort((a, b) => b.taxable - a.taxable);
  }, [db.sales]);

  // 5. STOCK VALUATION
  const valuationRows = useMemo(() => {
    return db.items.flatMap((itm) =>
      itm.batches.map((b) => {
        const vals = getBatchValuation(b);
        return {
          itemName: itm.name,
          company: itm.company,
          batchNo: b.batchNo,
          expiry: b.expiry,
          qty: b.qty,
          purchaseVal: vals.purchaseVal,
          ptrVal: vals.ptrVal,
          mrpVal: vals.mrpVal,
        };
      })
    );
  }, [db.items]);

  const handleExportCsv = () => {
    const stamp = new Date().toISOString().slice(0, 10);
    if (tab === 'inward') {
      const rows: Array<Array<string | number>> = [
        [
          'Entry No',
          'Supplier Bill No',
          'Date',
          'Supplier Name',
          'Supplier GSTIN',
          'Supply Type',
          'Taxable Value',
          'CGST',
          'SGST',
          'IGST',
          'Total Input GST',
          'Bill Total',
        ],
        ...filteredPurchases.map((b) => [
          b.entryNo,
          b.supplierBillNo,
          b.date,
          b.partyName,
          b.partyGstin || 'Unregistered',
          b.isInterState ? 'Inter-State (IGST)' : 'Intra-State (CGST+SGST)',
          b.taxableTotal.toFixed(2),
          b.cgstTotal.toFixed(2),
          b.sgstTotal.toFixed(2),
          b.igstTotal.toFixed(2),
          (b.cgstTotal + b.sgstTotal + b.igstTotal).toFixed(2),
          b.grandTotal.toFixed(2),
        ]),
        [
          'TOTAL',
          '',
          '',
          '',
          '',
          '',
          inwardTotals.taxable.toFixed(2),
          inwardTotals.cgst.toFixed(2),
          inwardTotals.sgst.toFixed(2),
          inwardTotals.igst.toFixed(2),
          inwardTotals.totalGst.toFixed(2),
          inwardTotals.grand.toFixed(2),
        ],
      ];
      downloadCsvFile(`Karan_Life_Care_Stock_Inward_GST_${stamp}.csv`, rows);
    } else if (tab === 'outward') {
      const rows: Array<Array<string | number>> = [
        [
          'Invoice No',
          'Date',
          'Bill Type',
          'Customer Name',
          'Customer GSTIN',
          'Supply Type',
          'Taxable Value',
          'CGST',
          'SGST',
          'IGST',
          'Total Output GST',
          'Grand Total',
        ],
        ...filteredSales.map((s) => {
          const sign = s.billType === 'credit-note' ? -1 : 1;
          return [
            s.invoiceNo,
            s.date,
            s.billType === 'credit-note'
              ? 'Credit Note'
              : s.billType === 'retail-bill'
              ? 'Retail Bill'
              : 'Tax Invoice',
            s.partyName,
            s.partyGstin || 'Unregistered',
            s.isInterState ? 'Inter-State (IGST)' : 'Intra-State (CGST+SGST)',
            (sign * s.taxableTotal).toFixed(2),
            (sign * s.cgstTotal).toFixed(2),
            (sign * s.sgstTotal).toFixed(2),
            (sign * s.igstTotal).toFixed(2),
            (sign * (s.cgstTotal + s.sgstTotal + s.igstTotal)).toFixed(2),
            (sign * s.grandTotal).toFixed(2),
          ];
        }),
        [
          'NET TOTAL',
          '',
          '',
          '',
          '',
          '',
          outwardTotals.taxable.toFixed(2),
          outwardTotals.cgst.toFixed(2),
          outwardTotals.sgst.toFixed(2),
          outwardTotals.igst.toFixed(2),
          outwardTotals.totalGst.toFixed(2),
          outwardTotals.grand.toFixed(2),
        ],
      ];
      downloadCsvFile(`Karan_Life_Care_Customer_Outward_GST_${stamp}.csv`, rows);
    } else if (tab === 'monthly-comparison') {
      const td = monthlyComparisonData.tillDate;
      const rows: Array<Array<string | number>> = [
        [
          'Month',
          'Supplier Bills',
          'Purchase Taxable',
          'Input CGST Paid',
          'Input SGST Paid',
          'Input IGST Paid',
          'Total Input GST (ITC Receivable)',
          'Customer Bills',
          'Sales Taxable',
          'Output CGST',
          'Output SGST',
          'Output IGST',
          'Total Output GST (Payable)',
          'Monthly Net GST Payable / (-ITC Credit)',
          'Cumulative Net GST Payable / (-ITC Credit)',
        ],
        ...visibleComparisonRows.map((r) => [
          r.monthLabel,
          r.purchaseCount,
          r.purchaseTaxable.toFixed(2),
          r.inCgst.toFixed(2),
          r.inSgst.toFixed(2),
          r.inIgst.toFixed(2),
          r.inTotalGst.toFixed(2),
          r.salesCount + (r.creditNoteCount > 0 ? ` (${r.creditNoteCount} CN)` : ''),
          r.salesTaxable.toFixed(2),
          r.outCgst.toFixed(2),
          r.outSgst.toFixed(2),
          r.outIgst.toFixed(2),
          r.outTotalGst.toFixed(2),
          r.netGst.toFixed(2),
          r.cumulativeNetGst.toFixed(2),
        ]),
        [
          'TILL DATE TOTAL',
          td.purchaseCount,
          td.purchaseTaxable.toFixed(2),
          td.inCgst.toFixed(2),
          td.inSgst.toFixed(2),
          td.inIgst.toFixed(2),
          td.inTotalGst.toFixed(2),
          td.salesCount,
          td.salesTaxable.toFixed(2),
          td.outCgst.toFixed(2),
          td.outSgst.toFixed(2),
          td.outIgst.toFixed(2),
          td.outTotalGst.toFixed(2),
          td.netGst.toFixed(2),
          td.netGst.toFixed(2),
        ],
      ];
      downloadCsvFile(`Karan_Life_Care_Monthly_GST_ITC_Comparison_${stamp}.csv`, rows);
    } else if (tab === 'auditor-statement') {
      const tag =
        auditorStatement.periodKey === 'custom'
          ? `${auditorStatement.fromDate}_to_${auditorStatement.toDate}`
          : auditorStatement.periodKey;
      const rows: Array<Array<string | number>> = [
        ['KARAN LIFE CARE - AUDITOR GST FILING STATEMENT', auditorStatement.periodLabel],
        ['GSTIN', db.company.gstin, 'From', auditorStatement.fromDate, 'To', auditorStatement.toDate],
        [],
        ['SECTION 1: GSTR-3B FILING SUMMARY', 'Taxable', 'CGST', 'SGST', 'IGST', 'Total GST', 'Grand Total'],
        [
          'B2B Outward Sales',
          auditorStatement.outwardB2b.taxable.toFixed(2),
          auditorStatement.outwardB2b.cgst.toFixed(2),
          auditorStatement.outwardB2b.sgst.toFixed(2),
          auditorStatement.outwardB2b.igst.toFixed(2),
          auditorStatement.outwardB2b.totalTax.toFixed(2),
          auditorStatement.outwardB2b.grandTotal.toFixed(2),
        ],
        [
          'B2C Outward Sales',
          auditorStatement.outwardB2c.taxable.toFixed(2),
          auditorStatement.outwardB2c.cgst.toFixed(2),
          auditorStatement.outwardB2c.sgst.toFixed(2),
          auditorStatement.outwardB2c.igst.toFixed(2),
          auditorStatement.outwardB2c.totalTax.toFixed(2),
          auditorStatement.outwardB2c.grandTotal.toFixed(2),
        ],
        [
          'Less: Credit Notes',
          (-auditorStatement.outwardCreditNotes.taxable).toFixed(2),
          (-auditorStatement.outwardCreditNotes.cgst).toFixed(2),
          (-auditorStatement.outwardCreditNotes.sgst).toFixed(2),
          (-auditorStatement.outwardCreditNotes.igst).toFixed(2),
          (-auditorStatement.outwardCreditNotes.totalTax).toFixed(2),
          (-auditorStatement.outwardCreditNotes.grandTotal).toFixed(2),
        ],
        [
          'NET OUTWARD LIABILITY (3.1)',
          auditorStatement.outwardNet.taxable.toFixed(2),
          auditorStatement.outwardNet.cgst.toFixed(2),
          auditorStatement.outwardNet.sgst.toFixed(2),
          auditorStatement.outwardNet.igst.toFixed(2),
          auditorStatement.outwardNet.totalTax.toFixed(2),
          auditorStatement.outwardNet.grandTotal.toFixed(2),
        ],
        [
          'LESS: PURCHASE INPUT ITC (4)',
          auditorStatement.inwardItc.taxable.toFixed(2),
          auditorStatement.inwardItc.cgst.toFixed(2),
          auditorStatement.inwardItc.sgst.toFixed(2),
          auditorStatement.inwardItc.igst.toFixed(2),
          auditorStatement.inwardItc.totalTax.toFixed(2),
          auditorStatement.inwardItc.grandTotal.toFixed(2),
        ],
        [
          'CURRENT PERIOD NET GST',
          '',
          auditorStatement.netCurrentMonth.cgst.toFixed(2),
          auditorStatement.netCurrentMonth.sgst.toFixed(2),
          auditorStatement.netCurrentMonth.igst.toFixed(2),
          auditorStatement.netCurrentMonth.total.toFixed(2),
          '',
        ],
        [
          'LESS: PRIOR MONTHS ITC CREDIT',
          '',
          auditorStatement.priorItcCarryForward.cgst.toFixed(2),
          auditorStatement.priorItcCarryForward.sgst.toFixed(2),
          auditorStatement.priorItcCarryForward.igst.toFixed(2),
          auditorStatement.priorItcCarryForward.total.toFixed(2),
          '',
        ],
        [
          'FINAL PAYABLE / (-ITC CREDIT)',
          '',
          auditorStatement.finalPayableAfterPriorItc.cgst.toFixed(2),
          auditorStatement.finalPayableAfterPriorItc.sgst.toFixed(2),
          auditorStatement.finalPayableAfterPriorItc.igst.toFixed(2),
          auditorStatement.finalPayableAfterPriorItc.total.toFixed(2),
          '',
        ],
        [],
        ['SECTION 2: B2B INVOICES (GSTR-1)', 'Buyer GSTIN', 'Buyer Name', 'Invoice No', 'Date', 'Taxable', 'CGST', 'SGST', 'IGST', 'Total'],
        ...auditorStatement.b2bInvoices.map((inv, idx) => [
          idx + 1,
          inv.partyGstin,
          inv.partyName,
          inv.invoiceNo,
          inv.date,
          inv.taxableTotal.toFixed(2),
          inv.cgstTotal.toFixed(2),
          inv.sgstTotal.toFixed(2),
          inv.igstTotal.toFixed(2),
          inv.grandTotal.toFixed(2),
        ]),
        [],
        ['SECTION 3: PURCHASE ITC BILLS (GSTR-2B)', 'Supplier GSTIN', 'Supplier Name', 'Bill No', 'Date', 'Taxable', 'CGST', 'SGST', 'IGST', 'Total'],
        ...auditorStatement.purchaseBills.map((p, idx) => [
          idx + 1,
          p.partyGstin || 'Unregistered',
          p.partyName,
          p.supplierBillNo || p.entryNo,
          p.date,
          p.taxableTotal.toFixed(2),
          p.cgstTotal.toFixed(2),
          p.sgstTotal.toFixed(2),
          p.igstTotal.toFixed(2),
          p.grandTotal.toFixed(2),
        ]),
      ];
      downloadCsvFile(`Karan_Auditor_GST_Statement_${tag}.csv`, rows);
    } else if (tab === 'hsn') {
      const rows: Array<Array<string | number>> = [
        ['HSN Code', 'GST %', 'Total Qty', 'Taxable Value', 'CGST', 'SGST', 'IGST'],
        ...hsnSummary.map((h) => [
          h.hsn,
          h.gstRate,
          h.qty,
          h.taxable.toFixed(2),
          h.cgst.toFixed(2),
          h.sgst.toFixed(2),
          h.igst.toFixed(2),
        ]),
      ];
      downloadCsvFile(`Karan_Life_Care_HSN_Summary_${stamp}.csv`, rows);
    } else {
      const rows: Array<Array<string | number>> = [
        ['Item Name', 'Manufacturer', 'Batch No', 'Expiry', 'Qty', 'Purchase Value', 'PTR Value', 'MRP Value'],
        ...valuationRows.map((v) => [
          v.itemName,
          v.company,
          v.batchNo,
          v.expiry,
          v.qty,
          v.purchaseVal.toFixed(2),
          v.ptrVal.toFixed(2),
          v.mrpVal.toFixed(2),
        ]),
      ];
      downloadCsvFile(`Karan_Life_Care_Stock_Valuation_${stamp}.csv`, rows);
    }
  };

  const togglePurchaseExpand = (id: string) => {
    setExpandedPurchaseIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const toggleSaleExpand = (id: string) => {
    setExpandedSaleIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const renderNetLabel = (netAmount: number) => {
    if (Math.abs(netAmount) < 0.01) {
      return <span className="font-mono font-bold text-slate-600 tabular-nums">{formatINR(0)} (Settled)</span>;
    }
    if (netAmount > 0) {
      return (
        <span className="font-mono font-bold text-rose-700 tabular-nums">
          {formatINR(netAmount)} <span className="font-sans text-[11px] font-semibold">(Payable)</span>
        </span>
      );
    }
    return (
      <span className="font-mono font-bold text-[#179642] tabular-nums">
        {formatINR(Math.abs(netAmount))}{' '}
        <span className="font-sans text-[11px] font-semibold">(ITC Credit)</span>
      </span>
    );
  };

  const td = monthlyComparisonData.tillDate;
  const tillDateCoveragePct =
    td.outTotalGst > 0 ? Math.min(999, Math.round((td.inTotalGst / td.outTotalGst) * 100)) : 0;

  return (
    <div className="space-y-5">
      {/* Top GSTR Inner Menu Tabs + Global Export Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap rounded-lg border border-slate-200 bg-slate-100 p-1">
          {[
            { id: 'inward', label: '1. Stock Inward (Supplier Bills)' },
            { id: 'outward', label: '2. Customer Bills (Stock Outward)' },
            { id: 'monthly-comparison', label: '3. Monthly GST & ITC Comparison' },
            { id: 'auditor-statement', label: '4. Auditor GST Filing Statement (PDF)' },
            { id: 'hsn', label: 'HSN Tax Summary' },
            { id: 'valuation', label: 'Stock Valuation' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as ReportTab)}
              className={`min-h-[38px] rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                tab === t.id
                  ? 'bg-white text-[#0B2A63] shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap"
          >
            <Download className="h-4 w-4 text-[#179642]" />
            <span>Export Tab CSV</span>
          </button>
          <button
            type="button"
            onClick={() => exportFullCsvBundle(db)}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap"
          >
            <Download className="h-4 w-4 text-[#0B2A63]" />
            <span>Backup All CSV</span>
          </button>
          <button
            type="button"
            onClick={() => exportFullBackupPdf(db)}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#0B2A63] px-4 py-2 text-xs font-semibold text-white hover:bg-[#08204c] whitespace-nowrap"
          >
            <FileText className="h-4 w-4" />
            <span>Backup Full PDF</span>
          </button>
        </div>
      </div>

      {/* ===================================================================== */}
      {/* TAB 1: STOCK INWARD - PURCHASE ENTRY BILLS (SUPPLIER GST / INPUT ITC) */}
      {/* ===================================================================== */}
      {tab === 'inward' && (
        <div className="space-y-4">
          {/* Filters Bar */}
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 mb-3 border-b border-slate-100">
              <div>
                <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <ArrowDownLeft className="h-4 w-4 text-[#179642]" />
                  <span>Stock Inward · Supplier Purchase Entry Bills (Input GST / ITC Paid)</span>
                </h2>
                <p className="text-xs text-slate-500">
                  Supplier-wise, invoice-wise, and date-wise complete breakup of CGST, SGST, and IGST paid on purchases
                </p>
              </div>
              <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-1">
                <button
                  type="button"
                  onClick={() => setInGroupMode('supplier-wise')}
                  className={`min-h-[34px] rounded-md px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                    inGroupMode === 'supplier-wise'
                      ? 'bg-[#0B2A63] text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Supplier-wise
                </button>
                <button
                  type="button"
                  onClick={() => setInGroupMode('invoice-wise')}
                  className={`min-h-[34px] rounded-md px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                    inGroupMode === 'invoice-wise'
                      ? 'bg-[#0B2A63] text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Invoice &amp; Date-wise
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-12 md:items-end">
              <div className="md:col-span-3">
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Filter by Supplier
                </label>
                <select
                  value={inSupplierId}
                  onChange={(e) => setInSupplierId(e.target.value)}
                  className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-900 focus:border-[#0B2A63] focus:outline-none"
                >
                  <option value="all">All Suppliers ({suppliersList.length})</option>
                  {suppliersList.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} {s.gstin ? `(${s.gstin})` : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-2">
                <label className="mb-1 block text-xs font-semibold text-slate-600">Month</label>
                <select
                  value={inMonth}
                  onChange={(e) => setInMonth(e.target.value)}
                  className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-900 focus:border-[#0B2A63] focus:outline-none"
                >
                  <option value="all">All Months</option>
                  {allMonths.map((m) => (
                    <option key={m} value={m}>
                      {formatMonthLabel(m)}
                    </option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-2">
                <label className="mb-1 flex items-center gap-1 text-xs font-semibold text-slate-600">
                  <Calendar className="h-3.5 w-3.5" />
                  <span>From Date</span>
                </label>
                <input
                  type="date"
                  value={inFromDate}
                  onChange={(e) => setInFromDate(e.target.value)}
                  className="min-h-[40px] w-full rounded-lg border border-slate-300 px-2.5 font-mono text-xs text-slate-900 focus:border-[#0B2A63] focus:outline-none"
                />
              </div>

              <div className="md:col-span-2">
                <label className="mb-1 flex items-center gap-1 text-xs font-semibold text-slate-600">
                  <Calendar className="h-3.5 w-3.5" />
                  <span>To Date</span>
                </label>
                <input
                  type="date"
                  value={inToDate}
                  onChange={(e) => setInToDate(e.target.value)}
                  className="min-h-[40px] w-full rounded-lg border border-slate-300 px-2.5 font-mono text-xs text-slate-900 focus:border-[#0B2A63] focus:outline-none"
                />
              </div>

              <div className="md:col-span-3 flex items-end gap-2">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={inSearch}
                    onChange={(e) => setInSearch(e.target.value)}
                    placeholder="Bill no, supplier, GSTIN..."
                    className="min-h-[40px] w-full rounded-lg border border-slate-300 pl-9 pr-3 text-xs text-slate-900 focus:border-[#0B2A63] focus:outline-none"
                  />
                </div>
                {(inSupplierId !== 'all' || inMonth !== 'all' || inFromDate || inToDate || inSearch) && (
                  <button
                    type="button"
                    onClick={() => {
                      setInSupplierId('all');
                      setInMonth('all');
                      setInFromDate('');
                      setInToDate('');
                      setInSearch('');
                    }}
                    className="min-h-[40px] rounded-lg border border-slate-300 px-3 text-xs font-semibold text-slate-600 hover:bg-slate-50 whitespace-nowrap"
                  >
                    Reset
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Stock Inward Summary KPIs */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs text-slate-500">Purchase Taxable Value</div>
              <div className="mt-1 font-mono text-lg font-bold text-slate-900 tabular-nums">
                {formatINR(inwardTotals.taxable)}
              </div>
              <div className="mt-0.5 text-xs text-slate-500 font-mono tabular-nums">
                {filteredPurchases.length} Supplier Bill(s) · {purchasesBySupplier.length} Supplier(s)
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs text-slate-500">Input CGST + SGST Paid</div>
              <div className="mt-1 font-mono text-lg font-bold text-slate-900 tabular-nums">
                {formatINR(inwardTotals.cgst + inwardTotals.sgst)}
              </div>
              <div className="mt-0.5 text-xs text-slate-500 font-mono tabular-nums">
                CGST: {formatNumber(inwardTotals.cgst)} · SGST: {formatNumber(inwardTotals.sgst)}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs text-slate-500">Input IGST Paid</div>
              <div className="mt-1 font-mono text-lg font-bold text-slate-900 tabular-nums">
                {formatINR(inwardTotals.igst)}
              </div>
              <div className="mt-0.5 text-xs text-slate-500">Inter-state inward purchases</div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs font-semibold text-[#179642]">
                Total Input GST Paid (ITC Receivable)
              </div>
              <div className="mt-1 font-mono text-lg font-extrabold text-[#179642] tabular-nums">
                {formatINR(inwardTotals.totalGst)}
              </div>
              <div className="mt-0.5 text-xs text-slate-500 font-mono tabular-nums">
                Bill Total: {formatINR(inwardTotals.grand)}
              </div>
            </div>
          </div>

          {/* Data Display */}
          {filteredPurchases.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
              No supplier purchase bills match your selected supplier, date range, or search filter.
            </div>
          ) : inGroupMode === 'supplier-wise' ? (
            <div className="space-y-4">
              {purchasesBySupplier.map((grp) => (
                <div
                  key={grp.partyId}
                  className="overflow-hidden rounded-xl border border-slate-200 bg-white"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-5 py-3.5">
                    <div>
                      <div className="text-sm font-bold text-slate-900">{grp.partyName}</div>
                      <div className="mt-0.5 font-mono text-[11px] text-slate-500">
                        GSTIN: {grp.gstin || 'Unregistered'} · {grp.bills.length} Bill(s)
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-4 font-mono text-xs tabular-nums">
                      <div>
                        <span className="text-slate-500">Taxable: </span>
                        <strong className="text-slate-900">{formatINR(grp.taxable)}</strong>
                      </div>
                      <div>
                        <span className="text-slate-500">CGST: </span>
                        <strong>{formatNumber(grp.cgst)}</strong>
                      </div>
                      <div>
                        <span className="text-slate-500">SGST: </span>
                        <strong>{formatNumber(grp.sgst)}</strong>
                      </div>
                      <div>
                        <span className="text-slate-500">IGST: </span>
                        <strong>{formatNumber(grp.igst)}</strong>
                      </div>
                      <div>
                        <span className="text-slate-500">Total Input GST: </span>
                        <strong className="text-[#179642]">{formatINR(grp.totalGst)}</strong>
                      </div>
                      <div>
                        <span className="text-slate-500">Total: </span>
                        <strong className="text-[#0B2A63]">{formatINR(grp.grandTotal)}</strong>
                      </div>
                    </div>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500">
                          <th className="w-8 px-3 py-2" />
                          <th className="px-3 py-2 font-semibold">Entry No</th>
                          <th className="px-3 py-2 font-semibold">Supplier Bill No</th>
                          <th className="px-3 py-2 font-semibold">Bill Date</th>
                          <th className="px-3 py-2 font-semibold">Tax Mode</th>
                          <th className="px-3 py-2 text-right font-semibold">Taxable</th>
                          <th className="px-3 py-2 text-right font-semibold">CGST</th>
                          <th className="px-3 py-2 text-right font-semibold">SGST</th>
                          <th className="px-3 py-2 text-right font-semibold">IGST</th>
                          <th className="px-3 py-2 text-right font-semibold">Total GST</th>
                          <th className="px-3 py-2 text-right font-semibold">Bill Total</th>
                          <th className="px-3 py-2 text-right font-semibold">PDF</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {grp.bills.map((bill) => {
                          const isOpen = Boolean(expandedPurchaseIds[bill.id]);
                          const billGst = bill.cgstTotal + bill.sgstTotal + bill.igstTotal;
                          return (
                            <React.Fragment key={bill.id}>
                              <tr className="hover:bg-slate-50">
                                <td className="px-3 py-2.5">
                                  <button
                                    type="button"
                                    onClick={() => togglePurchaseExpand(bill.id)}
                                    className="rounded p-1 text-slate-500 hover:bg-slate-200/70 hover:text-slate-900"
                                    title="Toggle item GST breakup"
                                  >
                                    {isOpen ? (
                                      <ChevronDown className="h-3.5 w-3.5" />
                                    ) : (
                                      <ChevronRight className="h-3.5 w-3.5" />
                                    )}
                                  </button>
                                </td>
                                <td className="px-3 py-2.5 font-mono font-semibold text-[#0B2A63]">
                                  {bill.entryNo}
                                </td>
                                <td className="px-3 py-2.5 font-mono font-semibold text-slate-800">
                                  {bill.supplierBillNo}
                                </td>
                                <td className="px-3 py-2.5 font-mono text-slate-600 tabular-nums">
                                  {formatDateDisplay(bill.date)}
                                </td>
                                <td className="px-3 py-2.5 text-slate-600">
                                  {bill.isInterState ? 'IGST' : 'CGST+SGST'}
                                </td>
                                <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                                  {formatNumber(bill.taxableTotal)}
                                </td>
                                <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                                  {formatNumber(bill.cgstTotal)}
                                </td>
                                <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                                  {formatNumber(bill.sgstTotal)}
                                </td>
                                <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                                  {formatNumber(bill.igstTotal)}
                                </td>
                                <td className="px-3 py-2.5 text-right font-mono font-bold text-[#179642] tabular-nums">
                                  {formatNumber(billGst)}
                                </td>
                                <td className="px-3 py-2.5 text-right font-mono font-bold text-slate-900 tabular-nums">
                                  {formatINR(bill.grandTotal)}
                                </td>
                                <td className="px-3 py-2.5 text-right">
                                  <button
                                    type="button"
                                    onClick={() => downloadPurchaseBillPdf(bill, db.company)}
                                    className="inline-flex min-h-[30px] items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-[#0B2A63] hover:bg-slate-50"
                                  >
                                    <Download className="h-3 w-3" />
                                    <span>PDF</span>
                                  </button>
                                </td>
                              </tr>
                              {isOpen && (
                                <tr className="bg-slate-50/70">
                                  <td colSpan={12} className="px-6 py-3">
                                    <div className="mb-1.5 text-[11px] font-bold text-slate-700">
                                      Item-wise Input GST Breakup · {bill.supplierBillNo}
                                    </div>
                                    <table className="w-full text-left text-[11px]">
                                      <thead>
                                        <tr className="border-b border-slate-200 text-slate-500">
                                          <th className="py-1 pr-3 font-semibold">Item</th>
                                          <th className="py-1 pr-3 font-semibold">HSN</th>
                                          <th className="py-1 pr-3 font-semibold">Batch / Exp</th>
                                          <th className="py-1 pr-3 text-right font-semibold">Qty+Free</th>
                                          <th className="py-1 pr-3 text-right font-semibold">GST%</th>
                                          <th className="py-1 pr-3 text-right font-semibold">Taxable</th>
                                          <th className="py-1 pr-3 text-right font-semibold">CGST</th>
                                          <th className="py-1 pr-3 text-right font-semibold">SGST</th>
                                          <th className="py-1 pr-3 text-right font-semibold">IGST</th>
                                          <th className="py-1 text-right font-semibold">Total</th>
                                        </tr>
                                      </thead>
                                      <tbody className="divide-y divide-slate-200/70">
                                        {bill.lines.map((l) => (
                                          <tr key={l.id}>
                                            <td className="py-1.5 pr-3 font-medium text-slate-900">
                                              {l.itemName}
                                            </td>
                                            <td className="py-1.5 pr-3 font-mono">{l.hsn}</td>
                                            <td className="py-1.5 pr-3 font-mono">
                                              {l.batchNo} · {formatExpiryDisplay(l.expiry)}
                                            </td>
                                            <td className="py-1.5 pr-3 text-right font-mono tabular-nums">
                                              {l.qty}
                                              {l.freeQty > 0 ? `+${l.freeQty}F` : ''}
                                            </td>
                                            <td className="py-1.5 pr-3 text-right font-mono tabular-nums">
                                              {l.gstRate}%
                                            </td>
                                            <td className="py-1.5 pr-3 text-right font-mono tabular-nums">
                                              {formatNumber(l.taxableAmount)}
                                            </td>
                                            <td className="py-1.5 pr-3 text-right font-mono tabular-nums">
                                              {formatNumber(l.cgstAmount)}
                                            </td>
                                            <td className="py-1.5 pr-3 text-right font-mono tabular-nums">
                                              {formatNumber(l.sgstAmount)}
                                            </td>
                                            <td className="py-1.5 pr-3 text-right font-mono tabular-nums">
                                              {formatNumber(l.igstAmount)}
                                            </td>
                                            <td className="py-1.5 text-right font-mono font-semibold tabular-nums">
                                              {formatNumber(l.totalAmount)}
                                            </td>
                                          </tr>
                                        ))}
                                      </tbody>
                                    </table>
                                  </td>
                                </tr>
                              )}
                            </React.Fragment>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <th className="w-8 px-3 py-2.5" />
                    <th className="px-3 py-2.5 font-semibold">Entry No</th>
                    <th className="px-3 py-2.5 font-semibold">Supplier Bill No</th>
                    <th className="px-3 py-2.5 font-semibold">Date</th>
                    <th className="px-3 py-2.5 font-semibold">Supplier Name</th>
                    <th className="px-3 py-2.5 font-semibold">GSTIN</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Taxable</th>
                    <th className="px-3 py-2.5 text-right font-semibold">CGST</th>
                    <th className="px-3 py-2.5 text-right font-semibold">SGST</th>
                    <th className="px-3 py-2.5 text-right font-semibold">IGST</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Total GST</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Bill Total</th>
                    <th className="px-3 py-2.5 text-right font-semibold">PDF</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredPurchases.map((bill) => {
                    const isOpen = Boolean(expandedPurchaseIds[bill.id]);
                    const billGst = bill.cgstTotal + bill.sgstTotal + bill.igstTotal;
                    return (
                      <React.Fragment key={bill.id}>
                        <tr className="hover:bg-slate-50">
                          <td className="px-3 py-2.5">
                            <button
                              type="button"
                              onClick={() => togglePurchaseExpand(bill.id)}
                              className="rounded p-1 text-slate-500 hover:bg-slate-200/70 hover:text-slate-900"
                              title="Toggle item GST breakup"
                            >
                              {isOpen ? (
                                <ChevronDown className="h-3.5 w-3.5" />
                              ) : (
                                <ChevronRight className="h-3.5 w-3.5" />
                              )}
                            </button>
                          </td>
                          <td className="px-3 py-2.5 font-mono font-semibold text-[#0B2A63]">
                            {bill.entryNo}
                          </td>
                          <td className="px-3 py-2.5 font-mono font-semibold text-slate-800">
                            {bill.supplierBillNo}
                          </td>
                          <td className="px-3 py-2.5 font-mono tabular-nums">
                            {formatDateDisplay(bill.date)}
                          </td>
                          <td className="px-3 py-2.5 font-medium text-slate-900">
                            {bill.partyName}
                          </td>
                          <td className="px-3 py-2.5 font-mono text-slate-600">
                            {bill.partyGstin || 'Unreg.'}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                            {formatNumber(bill.taxableTotal)}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                            {formatNumber(bill.cgstTotal)}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                            {formatNumber(bill.sgstTotal)}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                            {formatNumber(bill.igstTotal)}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono font-bold text-[#179642] tabular-nums">
                            {formatNumber(billGst)}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono font-bold tabular-nums">
                            {formatINR(bill.grandTotal)}
                          </td>
                          <td className="px-3 py-2.5 text-right">
                            <button
                              type="button"
                              onClick={() => downloadPurchaseBillPdf(bill, db.company)}
                              className="inline-flex min-h-[30px] items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-[#0B2A63] hover:bg-slate-50"
                            >
                              <Download className="h-3 w-3" />
                              <span>PDF</span>
                            </button>
                          </td>
                        </tr>
                        {isOpen && (
                          <tr className="bg-slate-50/70">
                            <td colSpan={13} className="px-6 py-3">
                              <table className="w-full text-left text-[11px]">
                                <thead>
                                  <tr className="border-b border-slate-200 text-slate-500">
                                    <th className="py-1 pr-3 font-semibold">Item</th>
                                    <th className="py-1 pr-3 font-semibold">HSN</th>
                                    <th className="py-1 pr-3 font-semibold">Batch / Exp</th>
                                    <th className="py-1 pr-3 text-right font-semibold">Qty</th>
                                    <th className="py-1 pr-3 text-right font-semibold">GST%</th>
                                    <th className="py-1 pr-3 text-right font-semibold">Taxable</th>
                                    <th className="py-1 pr-3 text-right font-semibold">CGST</th>
                                    <th className="py-1 pr-3 text-right font-semibold">SGST</th>
                                    <th className="py-1 pr-3 text-right font-semibold">IGST</th>
                                    <th className="py-1 text-right font-semibold">Total</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-200/70">
                                  {bill.lines.map((l) => (
                                    <tr key={l.id}>
                                      <td className="py-1.5 pr-3 font-medium text-slate-900">
                                        {l.itemName}
                                      </td>
                                      <td className="py-1.5 pr-3 font-mono">{l.hsn}</td>
                                      <td className="py-1.5 pr-3 font-mono">
                                        {l.batchNo} · {formatExpiryDisplay(l.expiry)}
                                      </td>
                                      <td className="py-1.5 pr-3 text-right font-mono tabular-nums">
                                        {l.qty}
                                        {l.freeQty > 0 ? `+${l.freeQty}F` : ''}
                                      </td>
                                      <td className="py-1.5 pr-3 text-right font-mono tabular-nums">
                                        {l.gstRate}%
                                      </td>
                                      <td className="py-1.5 pr-3 text-right font-mono tabular-nums">
                                        {formatNumber(l.taxableAmount)}
                                      </td>
                                      <td className="py-1.5 pr-3 text-right font-mono tabular-nums">
                                        {formatNumber(l.cgstAmount)}
                                      </td>
                                      <td className="py-1.5 pr-3 text-right font-mono tabular-nums">
                                        {formatNumber(l.sgstAmount)}
                                      </td>
                                      <td className="py-1.5 pr-3 text-right font-mono tabular-nums">
                                        {formatNumber(l.igstAmount)}
                                      </td>
                                      <td className="py-1.5 text-right font-mono font-semibold tabular-nums">
                                        {formatNumber(l.totalAmount)}
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-slate-300 bg-slate-50 font-mono text-xs font-extrabold tabular-nums">
                    <td colSpan={6} className="px-3 py-3 font-sans text-slate-900">
                      TOTAL ({filteredPurchases.length} Supplier Bills)
                    </td>
                    <td className="px-3 py-3 text-right">{formatNumber(inwardTotals.taxable)}</td>
                    <td className="px-3 py-3 text-right">{formatNumber(inwardTotals.cgst)}</td>
                    <td className="px-3 py-3 text-right">{formatNumber(inwardTotals.sgst)}</td>
                    <td className="px-3 py-3 text-right">{formatNumber(inwardTotals.igst)}</td>
                    <td className="px-3 py-3 text-right text-[#179642]">
                      {formatINR(inwardTotals.totalGst)}
                    </td>
                    <td className="px-3 py-3 text-right text-[#0B2A63]">
                      {formatINR(inwardTotals.grand)}
                    </td>
                    <td />
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 2: CUSTOMER BILLS - STOCK OUTWARD SALES BILLS (OUTPUT GST)        */}
      {/* ===================================================================== */}
      {tab === 'outward' && (
        <div className="space-y-4">
          {/* Filters Bar */}
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 mb-3 border-b border-slate-100">
              <div>
                <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <ArrowUpRight className="h-4 w-4 text-[#0B2A63]" />
                  <span>Customer Bills · Stock Outward Sales Register (Output GST Payable)</span>
                </h2>
                <p className="text-xs text-slate-500">
                  Customer-wise, invoice-wise, and date-wise complete breakup of CGST, SGST, and IGST (Credit Notes deducted automatically)
                </p>
              </div>
              <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-1">
                <button
                  type="button"
                  onClick={() => setOutGroupMode('customer-wise')}
                  className={`min-h-[34px] rounded-md px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                    outGroupMode === 'customer-wise'
                      ? 'bg-[#0B2A63] text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Customer-wise
                </button>
                <button
                  type="button"
                  onClick={() => setOutGroupMode('invoice-wise')}
                  className={`min-h-[34px] rounded-md px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                    outGroupMode === 'invoice-wise'
                      ? 'bg-[#0B2A63] text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Invoice &amp; Date-wise
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-12 md:items-end">
              <div className="md:col-span-3">
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Filter by Customer
                </label>
                <select
                  value={outCustomerId}
                  onChange={(e) => setOutCustomerId(e.target.value)}
                  className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-900 focus:border-[#0B2A63] focus:outline-none"
                >
                  <option value="all">All Customers ({customersList.length})</option>
                  {customersList.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} {c.gstin ? `(${c.gstin})` : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-2">
                <label className="mb-1 block text-xs font-semibold text-slate-600">Supply Type</label>
                <select
                  value={outSupplyFilter}
                  onChange={(e) => setOutSupplyFilter(e.target.value as typeof outSupplyFilter)}
                  className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-900 focus:border-[#0B2A63] focus:outline-none"
                >
                  <option value="all">All Bills</option>
                  <option value="b2b">B2B (GSTIN Registered)</option>
                  <option value="b2c">B2C (Unregistered)</option>
                  <option value="credit-note">Credit Notes Only</option>
                </select>
              </div>

              <div className="md:col-span-2">
                <label className="mb-1 block text-xs font-semibold text-slate-600">Month</label>
                <select
                  value={outMonth}
                  onChange={(e) => setOutMonth(e.target.value)}
                  className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-900 focus:border-[#0B2A63] focus:outline-none"
                >
                  <option value="all">All Months</option>
                  {allMonths.map((m) => (
                    <option key={m} value={m}>
                      {formatMonthLabel(m)}
                    </option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-2">
                <label className="mb-1 flex items-center gap-1 text-xs font-semibold text-slate-600">
                  <Calendar className="h-3.5 w-3.5" />
                  <span>From</span>
                </label>
                <input
                  type="date"
                  value={outFromDate}
                  onChange={(e) => setOutFromDate(e.target.value)}
                  className="min-h-[40px] w-full rounded-lg border border-slate-300 px-2 font-mono text-xs text-slate-900 focus:border-[#0B2A63] focus:outline-none"
                />
              </div>

              <div className="md:col-span-3 flex items-end gap-2">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={outSearch}
                    onChange={(e) => setOutSearch(e.target.value)}
                    placeholder="Invoice no, customer..."
                    className="min-h-[40px] w-full rounded-lg border border-slate-300 pl-9 pr-3 text-xs text-slate-900 focus:border-[#0B2A63] focus:outline-none"
                  />
                </div>
                {(outCustomerId !== 'all' ||
                  outSupplyFilter !== 'all' ||
                  outMonth !== 'all' ||
                  outFromDate ||
                  outToDate ||
                  outSearch) && (
                  <button
                    type="button"
                    onClick={() => {
                      setOutCustomerId('all');
                      setOutSupplyFilter('all');
                      setOutMonth('all');
                      setOutFromDate('');
                      setOutToDate('');
                      setOutSearch('');
                    }}
                    className="min-h-[40px] rounded-lg border border-slate-300 px-3 text-xs font-semibold text-slate-600 hover:bg-slate-50 whitespace-nowrap"
                  >
                    Reset
                  </button>
                )}
              </div>
            </div>

            {outFromDate && (
              <div className="mt-2 flex items-center gap-2 text-xs text-slate-600">
                <span>To Date:</span>
                <input
                  type="date"
                  value={outToDate}
                  onChange={(e) => setOutToDate(e.target.value)}
                  className="min-h-[34px] rounded-lg border border-slate-300 px-2 font-mono text-xs text-slate-900 focus:border-[#0B2A63] focus:outline-none"
                />
              </div>
            )}
          </div>

          {/* Stock Outward Summary KPIs */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs text-slate-500">Net Taxable Outward Sales</div>
              <div className="mt-1 font-mono text-lg font-bold text-slate-900 tabular-nums">
                {formatINR(outwardTotals.taxable)}
              </div>
              <div className="mt-0.5 text-xs text-slate-500 font-mono tabular-nums">
                B2B: {formatINR(outwardTotals.b2bTaxable)} · B2C: {formatINR(outwardTotals.b2cTaxable)}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs text-slate-500">Output CGST + SGST</div>
              <div className="mt-1 font-mono text-lg font-bold text-slate-900 tabular-nums">
                {formatINR(outwardTotals.cgst + outwardTotals.sgst)}
              </div>
              <div className="mt-0.5 text-xs text-slate-500 font-mono tabular-nums">
                CGST: {formatNumber(outwardTotals.cgst)} · SGST: {formatNumber(outwardTotals.sgst)}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs text-slate-500">Output IGST</div>
              <div className="mt-1 font-mono text-lg font-bold text-slate-900 tabular-nums">
                {formatINR(outwardTotals.igst)}
              </div>
              <div className="mt-0.5 text-xs text-slate-500">
                {filteredSales.length} Invoice(s) · {salesByCustomer.length} Customer(s)
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs font-semibold text-[#0B2A63]">
                Total Output GST Charged
              </div>
              <div className="mt-1 font-mono text-lg font-extrabold text-[#0B2A63] tabular-nums">
                {formatINR(outwardTotals.totalGst)}
              </div>
              <div className="mt-0.5 text-xs text-slate-500 font-mono tabular-nums">
                Net Billed: {formatINR(outwardTotals.grand)}
              </div>
            </div>
          </div>

          {/* Customer Bills Data */}
          {filteredSales.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
              No customer sale invoices match your selected filters.
            </div>
          ) : outGroupMode === 'customer-wise' ? (
            <div className="space-y-4">
              {salesByCustomer.map((grp) => (
                <div
                  key={grp.partyId}
                  className="overflow-hidden rounded-xl border border-slate-200 bg-white"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-5 py-3.5">
                    <div>
                      <div className="text-sm font-bold text-slate-900">{grp.partyName}</div>
                      <div className="mt-0.5 font-mono text-[11px] text-slate-500">
                        GSTIN: {grp.gstin || 'Unregistered (B2C)'} · {grp.invoices.length} Invoice(s)
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-4 font-mono text-xs tabular-nums">
                      <div>
                        <span className="text-slate-500">Taxable: </span>
                        <strong className="text-slate-900">{formatINR(grp.taxable)}</strong>
                      </div>
                      <div>
                        <span className="text-slate-500">CGST: </span>
                        <strong>{formatNumber(grp.cgst)}</strong>
                      </div>
                      <div>
                        <span className="text-slate-500">SGST: </span>
                        <strong>{formatNumber(grp.sgst)}</strong>
                      </div>
                      <div>
                        <span className="text-slate-500">IGST: </span>
                        <strong>{formatNumber(grp.igst)}</strong>
                      </div>
                      <div>
                        <span className="text-slate-500">Output GST: </span>
                        <strong className="text-[#0B2A63]">{formatINR(grp.totalGst)}</strong>
                      </div>
                      <div>
                        <span className="text-slate-500">Grand Total: </span>
                        <strong className="text-slate-950">{formatINR(grp.grandTotal)}</strong>
                      </div>
                    </div>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500">
                          <th className="w-8 px-3 py-2" />
                          <th className="px-3 py-2 font-semibold">Invoice No</th>
                          <th className="px-3 py-2 font-semibold">Date</th>
                          <th className="px-3 py-2 font-semibold">Type / Mode</th>
                          <th className="px-3 py-2 text-right font-semibold">Taxable</th>
                          <th className="px-3 py-2 text-right font-semibold">CGST</th>
                          <th className="px-3 py-2 text-right font-semibold">SGST</th>
                          <th className="px-3 py-2 text-right font-semibold">IGST</th>
                          <th className="px-3 py-2 text-right font-semibold">Total GST</th>
                          <th className="px-3 py-2 text-right font-semibold">Grand Total</th>
                          <th className="px-3 py-2 text-right font-semibold">View / PDF</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {grp.invoices.map((inv) => {
                          const isCn = inv.billType === 'credit-note';
                          const sign = isCn ? -1 : 1;
                          const isOpen = Boolean(expandedSaleIds[inv.id]);
                          const gstAmt = sign * (inv.cgstTotal + inv.sgstTotal + inv.igstTotal);
                          return (
                            <React.Fragment key={inv.id}>
                              <tr className="hover:bg-slate-50">
                                <td className="px-3 py-2.5">
                                  <button
                                    type="button"
                                    onClick={() => toggleSaleExpand(inv.id)}
                                    className="rounded p-1 text-slate-500 hover:bg-slate-200/70 hover:text-slate-900"
                                    title="Toggle item GST breakup"
                                  >
                                    {isOpen ? (
                                      <ChevronDown className="h-3.5 w-3.5" />
                                    ) : (
                                      <ChevronRight className="h-3.5 w-3.5" />
                                    )}
                                  </button>
                                </td>
                                <td className="px-3 py-2.5 font-mono font-bold text-[#0B2A63]">
                                  {inv.invoiceNo}
                                </td>
                                <td className="px-3 py-2.5 font-mono text-slate-600 tabular-nums">
                                  {formatDateDisplay(inv.date)}
                                </td>
                                <td className="px-3 py-2.5 text-slate-600">
                                  {isCn
                                    ? 'Credit Note (-)'
                                    : `${inv.isInterState ? 'IGST' : 'CGST+SGST'} · ${inv.paymentMode}`}
                                </td>
                                <td
                                  className={`px-3 py-2.5 text-right font-mono tabular-nums ${
                                    isCn ? 'text-amber-700' : ''
                                  }`}
                                >
                                  {formatNumber(sign * inv.taxableTotal)}
                                </td>
                                <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                                  {formatNumber(sign * inv.cgstTotal)}
                                </td>
                                <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                                  {formatNumber(sign * inv.sgstTotal)}
                                </td>
                                <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                                  {formatNumber(sign * inv.igstTotal)}
                                </td>
                                <td className="px-3 py-2.5 text-right font-mono font-bold text-[#0B2A63] tabular-nums">
                                  {formatNumber(gstAmt)}
                                </td>
                                <td className="px-3 py-2.5 text-right font-mono font-bold tabular-nums">
                                  {formatINR(sign * inv.grandTotal)}
                                </td>
                                <td className="px-3 py-2.5 text-right">
                                  <div className="inline-flex items-center gap-1">
                                    {onOpenA4Sheet && (
                                      <button
                                        type="button"
                                        onClick={() => onOpenA4Sheet(inv.id)}
                                        className="inline-flex min-h-[30px] items-center gap-1 rounded border border-[#0B2A63]/30 bg-[#0B2A63]/5 px-2 py-1 text-[11px] font-semibold text-[#0B2A63] hover:bg-[#0B2A63]/10"
                                      >
                                        <Printer className="h-3 w-3" />
                                        <span>A4</span>
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const cust = db.parties.find((p) => p.id === inv.partyId);
                                        void downloadSaleInvoicePdf(inv, db.company, cust, db.items);
                                      }}
                                      className="inline-flex min-h-[30px] items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                                    >
                                      <Download className="h-3 w-3" />
                                      <span>PDF</span>
                                    </button>
                                  </div>
                                </td>
                              </tr>
                              {isOpen && (
                                <tr className="bg-slate-50/70">
                                  <td colSpan={11} className="px-6 py-3">
                                    <div className="mb-1.5 text-[11px] font-bold text-slate-700">
                                      Item-wise Output GST Breakup · {inv.invoiceNo}
                                    </div>
                                    <table className="w-full text-left text-[11px]">
                                      <thead>
                                        <tr className="border-b border-slate-200 text-slate-500">
                                          <th className="py-1 pr-3 font-semibold">Item</th>
                                          <th className="py-1 pr-3 font-semibold">HSN</th>
                                          <th className="py-1 pr-3 font-semibold">Batch / Exp</th>
                                          <th className="py-1 pr-3 text-right font-semibold">Qty+Free</th>
                                          <th className="py-1 pr-3 text-right font-semibold">GST%</th>
                                          <th className="py-1 pr-3 text-right font-semibold">Taxable</th>
                                          <th className="py-1 pr-3 text-right font-semibold">CGST</th>
                                          <th className="py-1 pr-3 text-right font-semibold">SGST</th>
                                          <th className="py-1 pr-3 text-right font-semibold">IGST</th>
                                          <th className="py-1 text-right font-semibold">Total</th>
                                        </tr>
                                      </thead>
                                      <tbody className="divide-y divide-slate-200/70">
                                        {inv.lines.map((l) => (
                                          <tr key={l.id}>
                                            <td className="py-1.5 pr-3 font-medium text-slate-900">
                                              {l.itemName}
                                            </td>
                                            <td className="py-1.5 pr-3 font-mono">{l.hsn}</td>
                                            <td className="py-1.5 pr-3 font-mono">
                                              {l.batchNo} · {formatExpiryDisplay(l.expiry)}
                                            </td>
                                            <td className="py-1.5 pr-3 text-right font-mono tabular-nums">
                                              {l.qty}
                                              {l.freeQty > 0 ? `+${l.freeQty}F` : ''}
                                            </td>
                                            <td className="py-1.5 pr-3 text-right font-mono tabular-nums">
                                              {l.gstRate}%
                                            </td>
                                            <td className="py-1.5 pr-3 text-right font-mono tabular-nums">
                                              {formatNumber(sign * l.taxableAmount)}
                                            </td>
                                            <td className="py-1.5 pr-3 text-right font-mono tabular-nums">
                                              {formatNumber(sign * l.cgstAmount)}
                                            </td>
                                            <td className="py-1.5 pr-3 text-right font-mono tabular-nums">
                                              {formatNumber(sign * l.sgstAmount)}
                                            </td>
                                            <td className="py-1.5 pr-3 text-right font-mono tabular-nums">
                                              {formatNumber(sign * l.igstAmount)}
                                            </td>
                                            <td className="py-1.5 text-right font-mono font-semibold tabular-nums">
                                              {formatNumber(sign * l.totalAmount)}
                                            </td>
                                          </tr>
                                        ))}
                                      </tbody>
                                    </table>
                                  </td>
                                </tr>
                              )}
                            </React.Fragment>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <th className="w-8 px-3 py-2.5" />
                    <th className="px-3 py-2.5 font-semibold">Invoice No</th>
                    <th className="px-3 py-2.5 font-semibold">Date</th>
                    <th className="px-3 py-2.5 font-semibold">Customer Name</th>
                    <th className="px-3 py-2.5 font-semibold">GSTIN</th>
                    <th className="px-3 py-2.5 font-semibold">Type</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Taxable</th>
                    <th className="px-3 py-2.5 text-right font-semibold">CGST</th>
                    <th className="px-3 py-2.5 text-right font-semibold">SGST</th>
                    <th className="px-3 py-2.5 text-right font-semibold">IGST</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Total GST</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Grand Total</th>
                    <th className="px-3 py-2.5 text-right font-semibold">View / PDF</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredSales.map((inv) => {
                    const isCn = inv.billType === 'credit-note';
                    const sign = isCn ? -1 : 1;
                    const isOpen = Boolean(expandedSaleIds[inv.id]);
                    const gstAmt = sign * (inv.cgstTotal + inv.sgstTotal + inv.igstTotal);
                    return (
                      <React.Fragment key={inv.id}>
                        <tr className="hover:bg-slate-50">
                          <td className="px-3 py-2.5">
                            <button
                              type="button"
                              onClick={() => toggleSaleExpand(inv.id)}
                              className="rounded p-1 text-slate-500 hover:bg-slate-200/70 hover:text-slate-900"
                              title="Toggle item GST breakup"
                            >
                              {isOpen ? (
                                <ChevronDown className="h-3.5 w-3.5" />
                              ) : (
                                <ChevronRight className="h-3.5 w-3.5" />
                              )}
                            </button>
                          </td>
                          <td className="px-3 py-2.5 font-mono font-bold text-[#0B2A63]">
                            {inv.invoiceNo}
                          </td>
                          <td className="px-3 py-2.5 font-mono tabular-nums">
                            {formatDateDisplay(inv.date)}
                          </td>
                          <td className="px-3 py-2.5 font-medium text-slate-900">{inv.partyName}</td>
                          <td className="px-3 py-2.5 font-mono text-slate-600">
                            {inv.partyGstin || 'B2C'}
                          </td>
                          <td className="px-3 py-2.5 text-slate-600">
                            {isCn ? 'Credit Note (-)' : inv.isInterState ? 'IGST' : 'CGST+SGST'}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                            {formatNumber(sign * inv.taxableTotal)}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                            {formatNumber(sign * inv.cgstTotal)}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                            {formatNumber(sign * inv.sgstTotal)}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                            {formatNumber(sign * inv.igstTotal)}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono font-bold text-[#0B2A63] tabular-nums">
                            {formatNumber(gstAmt)}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono font-bold tabular-nums">
                            {formatINR(sign * inv.grandTotal)}
                          </td>
                          <td className="px-3 py-2.5 text-right">
                            <div className="inline-flex items-center gap-1">
                              {onOpenA4Sheet && (
                                <button
                                  type="button"
                                  onClick={() => onOpenA4Sheet(inv.id)}
                                  className="inline-flex min-h-[30px] items-center gap-1 rounded border border-[#0B2A63]/30 bg-[#0B2A63]/5 px-2 py-1 text-[11px] font-semibold text-[#0B2A63] hover:bg-[#0B2A63]/10"
                                >
                                  <Printer className="h-3 w-3" />
                                  <span>A4</span>
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  const cust = db.parties.find((p) => p.id === inv.partyId);
                                  void downloadSaleInvoicePdf(inv, db.company, cust, db.items);
                                }}
                                className="inline-flex min-h-[30px] items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                              >
                                <Download className="h-3 w-3" />
                                <span>PDF</span>
                              </button>
                            </div>
                          </td>
                        </tr>
                        {isOpen && (
                          <tr className="bg-slate-50/70">
                            <td colSpan={13} className="px-6 py-3">
                              <table className="w-full text-left text-[11px]">
                                <thead>
                                  <tr className="border-b border-slate-200 text-slate-500">
                                    <th className="py-1 pr-3 font-semibold">Item</th>
                                    <th className="py-1 pr-3 font-semibold">HSN</th>
                                    <th className="py-1 pr-3 font-semibold">Batch / Exp</th>
                                    <th className="py-1 pr-3 text-right font-semibold">Qty</th>
                                    <th className="py-1 pr-3 text-right font-semibold">GST%</th>
                                    <th className="py-1 pr-3 text-right font-semibold">Taxable</th>
                                    <th className="py-1 pr-3 text-right font-semibold">CGST</th>
                                    <th className="py-1 pr-3 text-right font-semibold">SGST</th>
                                    <th className="py-1 pr-3 text-right font-semibold">IGST</th>
                                    <th className="py-1 text-right font-semibold">Total</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-200/70">
                                  {inv.lines.map((l) => (
                                    <tr key={l.id}>
                                      <td className="py-1.5 pr-3 font-medium text-slate-900">
                                        {l.itemName}
                                      </td>
                                      <td className="py-1.5 pr-3 font-mono">{l.hsn}</td>
                                      <td className="py-1.5 pr-3 font-mono">
                                        {l.batchNo} · {formatExpiryDisplay(l.expiry)}
                                      </td>
                                      <td className="py-1.5 pr-3 text-right font-mono tabular-nums">
                                        {l.qty}
                                        {l.freeQty > 0 ? `+${l.freeQty}F` : ''}
                                      </td>
                                      <td className="py-1.5 pr-3 text-right font-mono tabular-nums">
                                        {l.gstRate}%
                                      </td>
                                      <td className="py-1.5 pr-3 text-right font-mono tabular-nums">
                                        {formatNumber(sign * l.taxableAmount)}
                                      </td>
                                      <td className="py-1.5 pr-3 text-right font-mono tabular-nums">
                                        {formatNumber(sign * l.cgstAmount)}
                                      </td>
                                      <td className="py-1.5 pr-3 text-right font-mono tabular-nums">
                                        {formatNumber(sign * l.sgstAmount)}
                                      </td>
                                      <td className="py-1.5 pr-3 text-right font-mono tabular-nums">
                                        {formatNumber(sign * l.igstAmount)}
                                      </td>
                                      <td className="py-1.5 text-right font-mono font-semibold tabular-nums">
                                        {formatNumber(sign * l.totalAmount)}
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-slate-300 bg-slate-50 font-mono text-xs font-extrabold tabular-nums">
                    <td colSpan={6} className="px-3 py-3 font-sans text-slate-900">
                      NET TOTAL ({filteredSales.length} Customer Bills)
                    </td>
                    <td className="px-3 py-3 text-right">{formatNumber(outwardTotals.taxable)}</td>
                    <td className="px-3 py-3 text-right">{formatNumber(outwardTotals.cgst)}</td>
                    <td className="px-3 py-3 text-right">{formatNumber(outwardTotals.sgst)}</td>
                    <td className="px-3 py-3 text-right">{formatNumber(outwardTotals.igst)}</td>
                    <td className="px-3 py-3 text-right text-[#0B2A63]">
                      {formatINR(outwardTotals.totalGst)}
                    </td>
                    <td className="px-3 py-3 text-right text-slate-950">
                      {formatINR(outwardTotals.grand)}
                    </td>
                    <td />
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 3: MONTHLY GST & ITC COMPARISON (RECEIVABLE VS PAYABLE / TILL DATE) */}
      {/* ===================================================================== */}
      {tab === 'monthly-comparison' && (
        <div className="space-y-5">
          {/* Section Header */}
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <Scale className="h-4 w-4 text-[#0B2A63]" />
                  <span>
                    Monthly GST &amp; ITC Comparison · GST Receivable (Paid to Suppliers) vs GST Payable (Customer Sales)
                  </span>
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Deducts Input GST already paid on supplier purchase bills from Output GST collected on customer sales bills — monthly-wise and till date.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={compMonthFilter}
                  onChange={(e) => setCompMonthFilter(e.target.value)}
                  aria-label="Filter comparison by month"
                  className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-900 focus:border-[#0B2A63] focus:outline-none"
                >
                  <option value="all">All Months ({monthlyComparisonData.rows.length})</option>
                  {allMonths.map((m) => (
                    <option key={m} value={m}>
                      {formatMonthLabel(m)}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => setCompSortDesc((v) => !v)}
                  className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                >
                  Order: {compSortDesc ? 'Newest First' : 'Chronological'}
                </button>
              </div>
            </div>
          </div>

          {/* TILL-DATE CUMULATIVE SUMMARY STRIP */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs font-semibold text-slate-500">
                Till-Date Output GST (Customer Sales)
              </div>
              <div className="mt-1 font-mono text-xl font-extrabold text-[#0B2A63] tabular-nums">
                {formatINR(td.outTotalGst)}
              </div>
              <div className="mt-1 text-xs font-mono text-slate-500 tabular-nums">
                CGST {formatNumber(td.outCgst)} · SGST {formatNumber(td.outSgst)} · IGST {formatNumber(td.outIgst)}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs font-semibold text-[#179642]">
                Till-Date GST Paid to Suppliers (Receivable ITC)
              </div>
              <div className="mt-1 font-mono text-xl font-extrabold text-[#179642] tabular-nums">
                {formatINR(td.inTotalGst)}
              </div>
              <div className="mt-1 text-xs font-mono text-slate-500 tabular-nums">
                CGST {formatNumber(td.inCgst)} · SGST {formatNumber(td.inSgst)} · IGST {formatNumber(td.inIgst)}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs font-semibold text-slate-500">
                Till-Date Net GST (Output minus Supplier Paid)
              </div>
              <div className="mt-1 text-xl">{renderNetLabel(td.netGst)}</div>
              <div className="mt-1 text-xs text-slate-500">
                {td.netGst > 0
                  ? 'Net cash GST liability remaining after ITC deduction'
                  : 'Excess Input Tax Credit available to offset future sales'}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs font-semibold text-slate-500">
                Till-Date Taxable Volume &amp; ITC Offset
              </div>
              <div className="mt-1 font-mono text-lg font-bold text-slate-900 tabular-nums">
                {tillDateCoveragePct}% Offset by ITC
              </div>
              <div className="mt-1 text-xs font-mono text-slate-500 tabular-nums">
                Sales: {formatINR(td.salesTaxable)} · Purch: {formatINR(td.purchaseTaxable)}
              </div>
            </div>
          </div>

          {/* TILL-DATE COMPONENT-WISE COMPARISON TABLE (CGST / SGST / IGST / TOTAL) */}
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="border-b border-slate-200 bg-slate-50 px-5 py-3">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                Till-Date Tax Head Comparison &amp; Deduction Summary
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-600">
                    <th className="px-4 py-2.5 font-semibold">Tax Head</th>
                    <th className="px-4 py-2.5 text-right font-semibold">
                      Customer Sales GST (Output Payable)
                    </th>
                    <th className="px-4 py-2.5 text-right font-semibold">
                      Less: Supplier GST Already Paid (Input ITC)
                    </th>
                    <th className="px-4 py-2.5 text-right font-semibold">
                      Net Payable / (Excess ITC Credit)
                    </th>
                    <th className="px-4 py-2.5 font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                  {[
                    { label: 'CGST', outVal: td.outCgst, inVal: td.inCgst, netVal: td.netCgst },
                    { label: 'SGST', outVal: td.outSgst, inVal: td.inSgst, netVal: td.netSgst },
                    { label: 'IGST', outVal: td.outIgst, inVal: td.inIgst, netVal: td.netIgst },
                  ].map((row) => (
                    <tr key={row.label} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5 font-sans font-bold text-slate-900">{row.label}</td>
                      <td className="px-4 py-2.5 text-right font-semibold text-[#0B2A63]">
                        {formatINR(row.outVal)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-semibold text-[#179642]">
                        - {formatINR(row.inVal)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-bold">
                        {row.netVal >= 0 ? formatINR(row.netVal) : `- ${formatINR(Math.abs(row.netVal))}`}
                      </td>
                      <td className="px-4 py-2.5 font-sans text-xs">
                        {Math.abs(row.netVal) < 0.01 ? (
                          <span className="text-slate-500">Settled</span>
                        ) : row.netVal > 0 ? (
                          <span className="font-semibold text-rose-700">Payable to Govt</span>
                        ) : (
                          <span className="font-semibold text-[#179642]">ITC Credit Carried Forward</span>
                        )}
                      </td>
                    </tr>
                  ))}
                  <tr className="border-t-2 border-slate-300 bg-slate-50 text-xs font-extrabold">
                    <td className="px-4 py-3 font-sans text-slate-950">TOTAL GST (ALL HEADS)</td>
                    <td className="px-4 py-3 text-right text-[#0B2A63]">
                      {formatINR(td.outTotalGst)}
                    </td>
                    <td className="px-4 py-3 text-right text-[#179642]">
                      - {formatINR(td.inTotalGst)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {td.netGst >= 0 ? formatINR(td.netGst) : `- ${formatINR(Math.abs(td.netGst))}`}
                    </td>
                    <td className="px-4 py-3 font-sans">{renderNetLabel(td.netGst)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          {/* MONTHLY-WISE COMPARISON REGISTER */}
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-5 py-3">
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                  Monthly-wise GST Receivable (Supplier Paid) vs GST Payable (Customer Sales)
                </h3>
                <p className="text-[11px] text-slate-500">
                  Click any month row to inspect that month&apos;s exact supplier &amp; customer GST bills below
                </p>
              </div>
              <div className="flex items-center gap-4 text-[11px] text-slate-600">
                <span>Blue = Customer Output GST</span>
                <span aria-hidden="true">·</span>
                <span>Green = Supplier Input GST Paid</span>
              </div>
            </div>

            {visibleComparisonRows.length === 0 ? (
              <div className="p-10 text-center text-sm text-slate-500">
                No purchase or sales GST records found for the selected month.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-600">
                      <th className="px-3 py-2.5 font-semibold">Month</th>
                      <th className="px-3 py-2.5 text-right font-semibold">Purch Taxable</th>
                      <th className="px-3 py-2.5 text-right font-semibold">In CGST</th>
                      <th className="px-3 py-2.5 text-right font-semibold">In SGST</th>
                      <th className="px-3 py-2.5 text-right font-semibold">In IGST</th>
                      <th className="px-3 py-2.5 text-right font-semibold text-[#179642]">
                        Input GST Paid
                      </th>
                      <th className="px-3 py-2.5 text-right font-semibold">Sales Taxable</th>
                      <th className="px-3 py-2.5 text-right font-semibold">Out CGST</th>
                      <th className="px-3 py-2.5 text-right font-semibold">Out SGST</th>
                      <th className="px-3 py-2.5 text-right font-semibold">Out IGST</th>
                      <th className="px-3 py-2.5 text-right font-semibold text-[#0B2A63]">
                        Output GST
                      </th>
                      <th className="px-3 py-2.5 text-right font-semibold">
                        Monthly Net (Payable / Credit)
                      </th>
                      <th className="px-3 py-2.5 text-right font-semibold">
                        Cumulative Till-Date
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                    {visibleComparisonRows.map((row) => {
                      const isSelected = activeDrillMonthKey === row.monthKey;
                      const maxBar = Math.max(row.inTotalGst, row.outTotalGst, 1);
                      const inPct = Math.round((row.inTotalGst / maxBar) * 100);
                      const outPct = Math.round((row.outTotalGst / maxBar) * 100);
                      return (
                        <tr
                          key={row.monthKey}
                          onClick={() => setSelectedDrillMonth(row.monthKey)}
                          className={`cursor-pointer transition-colors ${
                            isSelected ? 'bg-[#0B2A63]/5' : 'hover:bg-slate-50'
                          }`}
                        >
                          <td className="px-3 py-3 font-sans">
                            <div className="font-bold text-slate-900">{row.monthLabel}</div>
                            <div className="text-[10.5px] text-slate-500">
                              {row.purchaseCount} In · {row.salesCount} Out
                              {row.creditNoteCount > 0 ? ` · ${row.creditNoteCount} CN` : ''}
                            </div>
                            <div className="mt-1.5 w-24 space-y-1">
                              <div className="h-1.5 w-full rounded bg-slate-100 overflow-hidden">
                                <div
                                  className="h-full bg-[#0B2A63]"
                                  style={{ width: `${outPct}%` }}
                                />
                              </div>
                              <div className="h-1.5 w-full rounded bg-slate-100 overflow-hidden">
                                <div
                                  className="h-full bg-[#179642]"
                                  style={{ width: `${inPct}%` }}
                                />
                              </div>
                            </div>
                          </td>
                          <td className="px-3 py-3 text-right">{formatNumber(row.purchaseTaxable)}</td>
                          <td className="px-3 py-3 text-right">{formatNumber(row.inCgst)}</td>
                          <td className="px-3 py-3 text-right">{formatNumber(row.inSgst)}</td>
                          <td className="px-3 py-3 text-right">{formatNumber(row.inIgst)}</td>
                          <td className="px-3 py-3 text-right font-bold text-[#179642]">
                            {formatINR(row.inTotalGst)}
                          </td>
                          <td className="px-3 py-3 text-right">{formatNumber(row.salesTaxable)}</td>
                          <td className="px-3 py-3 text-right">{formatNumber(row.outCgst)}</td>
                          <td className="px-3 py-3 text-right">{formatNumber(row.outSgst)}</td>
                          <td className="px-3 py-3 text-right">{formatNumber(row.outIgst)}</td>
                          <td className="px-3 py-3 text-right font-bold text-[#0B2A63]">
                            {formatINR(row.outTotalGst)}
                          </td>
                          <td className="px-3 py-3 text-right">{renderNetLabel(row.netGst)}</td>
                          <td className="px-3 py-3 text-right">
                            {renderNetLabel(row.cumulativeNetGst)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr className="border-t-2 border-slate-300 bg-slate-50 font-mono text-xs font-extrabold tabular-nums">
                      <td className="px-3 py-3 font-sans text-slate-950">TILL DATE</td>
                      <td className="px-3 py-3 text-right">{formatNumber(td.purchaseTaxable)}</td>
                      <td className="px-3 py-3 text-right">{formatNumber(td.inCgst)}</td>
                      <td className="px-3 py-3 text-right">{formatNumber(td.inSgst)}</td>
                      <td className="px-3 py-3 text-right">{formatNumber(td.inIgst)}</td>
                      <td className="px-3 py-3 text-right text-[#179642]">
                        {formatINR(td.inTotalGst)}
                      </td>
                      <td className="px-3 py-3 text-right">{formatNumber(td.salesTaxable)}</td>
                      <td className="px-3 py-3 text-right">{formatNumber(td.outCgst)}</td>
                      <td className="px-3 py-3 text-right">{formatNumber(td.outSgst)}</td>
                      <td className="px-3 py-3 text-right">{formatNumber(td.outIgst)}</td>
                      <td className="px-3 py-3 text-right text-[#0B2A63]">
                        {formatINR(td.outTotalGst)}
                      </td>
                      <td className="px-3 py-3 text-right">{renderNetLabel(td.netGst)}</td>
                      <td className="px-3 py-3 text-right">{renderNetLabel(td.netGst)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </div>

          {/* SELECTED MONTH SIDE-BY-SIDE DRILL-DOWN */}
          {drillMonthData && (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-3">
                  <div>
                    <div className="text-xs font-bold text-slate-900">
                      {drillMonthData.summary.monthLabel} · Supplier Bills (GST Paid)
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Deductible Input Tax Credit ({drillMonthData.purchases.length} bills)
                    </div>
                  </div>
                  <div className="font-mono text-xs font-bold text-[#179642] tabular-nums">
                    {formatINR(drillMonthData.summary.inTotalGst)}
                  </div>
                </div>
                {drillMonthData.purchases.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-500">
                    No supplier purchase bills recorded in {drillMonthData.summary.monthLabel}.
                  </div>
                ) : (
                  <div className="max-h-[300px] overflow-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500">
                          <th className="px-3 py-2 font-semibold">Bill No</th>
                          <th className="px-3 py-2 font-semibold">Date</th>
                          <th className="px-3 py-2 font-semibold">Supplier</th>
                          <th className="px-3 py-2 text-right font-semibold">CGST+SGST / IGST</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {drillMonthData.purchases.map((p) => (
                          <tr key={p.id}>
                            <td className="px-3 py-2 font-mono font-semibold text-slate-900">
                              {p.supplierBillNo}
                            </td>
                            <td className="px-3 py-2 font-mono text-slate-600 tabular-nums">
                              {formatDateDisplay(p.date)}
                            </td>
                            <td className="px-3 py-2 truncate max-w-[160px]">{p.partyName}</td>
                            <td className="px-3 py-2 text-right font-mono font-bold text-[#179642] tabular-nums">
                              {formatINR(p.cgstTotal + p.sgstTotal + p.igstTotal)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-3">
                  <div>
                    <div className="text-xs font-bold text-slate-900">
                      {drillMonthData.summary.monthLabel} · Customer Bills (Output GST)
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Sales Output Liability ({drillMonthData.sales.length} bills)
                    </div>
                  </div>
                  <div className="font-mono text-xs font-bold text-[#0B2A63] tabular-nums">
                    {formatINR(drillMonthData.summary.outTotalGst)}
                  </div>
                </div>
                {drillMonthData.sales.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-500">
                    No customer sale invoices recorded in {drillMonthData.summary.monthLabel}.
                  </div>
                ) : (
                  <div className="max-h-[300px] overflow-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500">
                          <th className="px-3 py-2 font-semibold">Invoice No</th>
                          <th className="px-3 py-2 font-semibold">Date</th>
                          <th className="px-3 py-2 font-semibold">Customer</th>
                          <th className="px-3 py-2 text-right font-semibold">Output GST</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {drillMonthData.sales.map((s) => {
                          const sign = s.billType === 'credit-note' ? -1 : 1;
                          const gst = sign * (s.cgstTotal + s.sgstTotal + s.igstTotal);
                          return (
                            <tr key={s.id}>
                              <td className="px-3 py-2 font-mono font-semibold text-[#0B2A63]">
                                {s.invoiceNo}
                              </td>
                              <td className="px-3 py-2 font-mono text-slate-600 tabular-nums">
                                {formatDateDisplay(s.date)}
                              </td>
                              <td className="px-3 py-2 truncate max-w-[160px]">
                                {s.partyName}
                                {s.billType === 'credit-note' ? ' (CN)' : ''}
                              </td>
                              <td className="px-3 py-2 text-right font-mono font-bold text-[#0B2A63] tabular-nums">
                                {formatINR(gst)}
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
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 4: AUDITOR MONTHLY GST FILING STATEMENT (GSTR-1 / GSTR-2B / 3B)   */}
      {/* ===================================================================== */}
      {tab === 'auditor-statement' && (
        <div className="space-y-5">
          {/* Auditor Controls Header */}
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
              <div>
                <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                  <FileCheck2 className="h-4 w-4 text-[#0B2A63]" />
                  <span>Monthly GST Filing Statement for Auditor (GSTR-1 · GSTR-2B ITC · GSTR-3B)</span>
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Complete CA / Auditor filing statement with GSTR-3B net tax payable, carried-forward ITC, slab-wise breakup, B2B/B2C registers, supplier ITC bills &amp; HSN summary.
                </p>

                <div className="mt-3 flex flex-wrap items-end gap-3">
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                      Statement Period Mode
                    </label>
                    <div className="inline-flex rounded-lg border border-slate-300 bg-slate-100 p-0.5">
                      <button
                        type="button"
                        onClick={() => setAuditorMode('month')}
                        className={`min-h-[34px] rounded-md px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                          auditorMode === 'month'
                            ? 'bg-[#0B2A63] text-white'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        Monthly Return
                      </button>
                      <button
                        type="button"
                        onClick={() => setAuditorMode('custom')}
                        className={`min-h-[34px] rounded-md px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                          auditorMode === 'custom'
                            ? 'bg-[#0B2A63] text-white'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        Custom Date Range
                      </button>
                    </div>
                  </div>

                  {auditorMode === 'month' ? (
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                        Select Filing Month
                      </label>
                      <select
                        value={auditorMonth}
                        onChange={(e) => setAuditorMonth(e.target.value)}
                        className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-900 focus:border-[#0B2A63] focus:outline-none"
                      >
                        {auditorMonthOptions.map((m) => (
                          <option key={m} value={m}>
                            {formatMonthTitle(m)} ({m})
                          </option>
                        ))}
                      </select>
                    </div>
                  ) : (
                    <>
                      <div>
                        <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                          From Date
                        </label>
                        <input
                          type="date"
                          value={auditorFromDate}
                          onChange={(e) => setAuditorFromDate(e.target.value || currentMonthKey + '-01')}
                          className="min-h-[38px] rounded-lg border border-slate-300 px-2.5 font-mono text-xs text-slate-900 focus:border-[#0B2A63] focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                          To Date
                        </label>
                        <input
                          type="date"
                          value={auditorToDate}
                          onChange={(e) => setAuditorToDate(e.target.value || getTodayIso())}
                          className="min-h-[38px] rounded-lg border border-slate-300 px-2.5 font-mono text-xs text-slate-900 focus:border-[#0B2A63] focus:outline-none"
                        />
                      </div>
                    </>
                  )}

                  <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
                    <span className="text-slate-500">Period: </span>
                    <strong className="font-mono text-slate-900">
                      {formatDateDisplay(auditorStatement.fromDate)} →{' '}
                      {formatDateDisplay(auditorStatement.toDate)}
                    </strong>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => downloadAuditorGstFilingPdf(auditorStatement, db.company)}
                  className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-[#0B2A63] px-4 py-2 text-xs font-semibold text-white hover:bg-[#08204c] whitespace-nowrap"
                >
                  <FileText className="h-4 w-4" />
                  <span>Download Auditor GST Filing PDF</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportCsv}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                >
                  <Download className="h-4 w-4 text-[#179642]" />
                  <span>Auditor CSV</span>
                </button>
              </div>
            </div>
          </div>

          {/* Auditor KPI Summary Strip */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs font-semibold text-slate-500">
                Table 3.1 Output GST ({auditorStatement.outwardB2b.count + auditorStatement.outwardB2c.count} Bills)
              </div>
              <div className="mt-1 font-mono text-xl font-extrabold text-[#0B2A63] tabular-nums">
                {formatINR(auditorStatement.outwardNet.totalTax)}
              </div>
              <div className="mt-1 font-mono text-[11px] text-slate-500 tabular-nums">
                Taxable: {formatINR(auditorStatement.outwardNet.taxable)}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs font-semibold text-[#179642]">
                Table 4 Eligible Input ITC ({auditorStatement.inwardItc.count} Bills)
              </div>
              <div className="mt-1 font-mono text-xl font-extrabold text-[#179642] tabular-nums">
                {formatINR(auditorStatement.inwardItc.totalTax)}
              </div>
              <div className="mt-1 font-mono text-[11px] text-slate-500 tabular-nums">
                Taxable: {formatINR(auditorStatement.inwardItc.taxable)}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs font-semibold text-slate-500">
                Current Period Net Tax (Output − ITC)
              </div>
              <div className="mt-1 text-lg">
                {renderNetLabel(auditorStatement.netCurrentMonth.total)}
              </div>
              <div className="mt-1 font-mono text-[11px] text-slate-500 tabular-nums">
                Prior ITC C/F: {formatINR(auditorStatement.priorItcCarryForward.total)}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs font-semibold text-slate-500">
                Final Cash Payable / Closing ITC
              </div>
              <div className="mt-1 text-lg">
                {renderNetLabel(auditorStatement.finalPayableAfterPriorItc.total)}
              </div>
              <div className="mt-1 text-[11px] text-slate-500">
                After adjusting prior months excess ITC
              </div>
            </div>
          </div>

          {/* SECTION 1: GSTR-3B COMPUTATION TABLE */}
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="border-b border-slate-200 bg-slate-50 px-5 py-3">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                1. GSTR-3B Executive Tax Computation · {auditorStatement.periodLabel}
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-600">
                    <th className="px-4 py-2.5 font-semibold">Return Particulars</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Taxable Value</th>
                    <th className="px-4 py-2.5 text-right font-semibold">CGST</th>
                    <th className="px-4 py-2.5 text-right font-semibold">SGST</th>
                    <th className="px-4 py-2.5 text-right font-semibold">IGST</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Total GST</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Invoice Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                  <tr className="hover:bg-slate-50">
                    <td className="px-4 py-2.5 font-sans font-medium text-slate-800">
                      3.1(a) B2B Outward Supplies ({auditorStatement.outwardB2b.count} GSTIN Bills)
                    </td>
                    <td className="px-4 py-2.5 text-right">{formatNumber(auditorStatement.outwardB2b.taxable)}</td>
                    <td className="px-4 py-2.5 text-right">{formatNumber(auditorStatement.outwardB2b.cgst)}</td>
                    <td className="px-4 py-2.5 text-right">{formatNumber(auditorStatement.outwardB2b.sgst)}</td>
                    <td className="px-4 py-2.5 text-right">{formatNumber(auditorStatement.outwardB2b.igst)}</td>
                    <td className="px-4 py-2.5 text-right font-semibold">{formatNumber(auditorStatement.outwardB2b.totalTax)}</td>
                    <td className="px-4 py-2.5 text-right">{formatINR(auditorStatement.outwardB2b.grandTotal)}</td>
                  </tr>
                  <tr className="hover:bg-slate-50">
                    <td className="px-4 py-2.5 font-sans font-medium text-slate-800">
                      3.1(a) B2C Outward Supplies ({auditorStatement.outwardB2c.count} Unregistered Bills)
                    </td>
                    <td className="px-4 py-2.5 text-right">{formatNumber(auditorStatement.outwardB2c.taxable)}</td>
                    <td className="px-4 py-2.5 text-right">{formatNumber(auditorStatement.outwardB2c.cgst)}</td>
                    <td className="px-4 py-2.5 text-right">{formatNumber(auditorStatement.outwardB2c.sgst)}</td>
                    <td className="px-4 py-2.5 text-right">{formatNumber(auditorStatement.outwardB2c.igst)}</td>
                    <td className="px-4 py-2.5 text-right font-semibold">{formatNumber(auditorStatement.outwardB2c.totalTax)}</td>
                    <td className="px-4 py-2.5 text-right">{formatINR(auditorStatement.outwardB2c.grandTotal)}</td>
                  </tr>
                  <tr className="hover:bg-slate-50">
                    <td className="px-4 py-2.5 font-sans font-medium text-amber-800">
                      Less: Credit Notes / Sales Returns ({auditorStatement.outwardCreditNotes.count} Notes)
                    </td>
                    <td className="px-4 py-2.5 text-right text-amber-800">
                      -{formatNumber(auditorStatement.outwardCreditNotes.taxable)}
                    </td>
                    <td className="px-4 py-2.5 text-right text-amber-800">
                      -{formatNumber(auditorStatement.outwardCreditNotes.cgst)}
                    </td>
                    <td className="px-4 py-2.5 text-right text-amber-800">
                      -{formatNumber(auditorStatement.outwardCreditNotes.sgst)}
                    </td>
                    <td className="px-4 py-2.5 text-right text-amber-800">
                      -{formatNumber(auditorStatement.outwardCreditNotes.igst)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-semibold text-amber-800">
                      -{formatNumber(auditorStatement.outwardCreditNotes.totalTax)}
                    </td>
                    <td className="px-4 py-2.5 text-right text-amber-800">
                      -{formatINR(auditorStatement.outwardCreditNotes.grandTotal)}
                    </td>
                  </tr>
                  <tr className="bg-blue-50 font-bold text-[#0B2A63]">
                    <td className="px-4 py-2.5 font-sans">NET OUTWARD TAX LIABILITY (Table 3.1 Total)</td>
                    <td className="px-4 py-2.5 text-right">{formatNumber(auditorStatement.outwardNet.taxable)}</td>
                    <td className="px-4 py-2.5 text-right">{formatNumber(auditorStatement.outwardNet.cgst)}</td>
                    <td className="px-4 py-2.5 text-right">{formatNumber(auditorStatement.outwardNet.sgst)}</td>
                    <td className="px-4 py-2.5 text-right">{formatNumber(auditorStatement.outwardNet.igst)}</td>
                    <td className="px-4 py-2.5 text-right">{formatINR(auditorStatement.outwardNet.totalTax)}</td>
                    <td className="px-4 py-2.5 text-right">{formatINR(auditorStatement.outwardNet.grandTotal)}</td>
                  </tr>
                  <tr className="bg-emerald-50 font-bold text-[#179642]">
                    <td className="px-4 py-2.5 font-sans">
                      4. Less: Eligible Input Tax Credit — Supplier Bills ({auditorStatement.inwardItc.count} Bills)
                    </td>
                    <td className="px-4 py-2.5 text-right">{formatNumber(auditorStatement.inwardItc.taxable)}</td>
                    <td className="px-4 py-2.5 text-right">{formatNumber(auditorStatement.inwardItc.cgst)}</td>
                    <td className="px-4 py-2.5 text-right">{formatNumber(auditorStatement.inwardItc.sgst)}</td>
                    <td className="px-4 py-2.5 text-right">{formatNumber(auditorStatement.inwardItc.igst)}</td>
                    <td className="px-4 py-2.5 text-right">{formatINR(auditorStatement.inwardItc.totalTax)}</td>
                    <td className="px-4 py-2.5 text-right">{formatINR(auditorStatement.inwardItc.grandTotal)}</td>
                  </tr>
                  <tr className="bg-slate-50 font-bold">
                    <td className="px-4 py-2.5 font-sans text-slate-800">
                      Current Period Net GST (Output − Current Input ITC)
                    </td>
                    <td className="px-4 py-2.5 text-right">-</td>
                    <td className="px-4 py-2.5 text-right">{renderNetLabel(auditorStatement.netCurrentMonth.cgst)}</td>
                    <td className="px-4 py-2.5 text-right">{renderNetLabel(auditorStatement.netCurrentMonth.sgst)}</td>
                    <td className="px-4 py-2.5 text-right">{renderNetLabel(auditorStatement.netCurrentMonth.igst)}</td>
                    <td className="px-4 py-2.5 text-right">{renderNetLabel(auditorStatement.netCurrentMonth.total)}</td>
                    <td className="px-4 py-2.5 text-right">-</td>
                  </tr>
                  <tr>
                    <td className="px-4 py-2.5 font-sans text-slate-600">
                      Less: Opening Excess ITC Credit Carried Forward from Prior Months
                    </td>
                    <td className="px-4 py-2.5 text-right">-</td>
                    <td className="px-4 py-2.5 text-right text-[#179642]">
                      {formatNumber(auditorStatement.priorItcCarryForward.cgst)}
                    </td>
                    <td className="px-4 py-2.5 text-right text-[#179642]">
                      {formatNumber(auditorStatement.priorItcCarryForward.sgst)}
                    </td>
                    <td className="px-4 py-2.5 text-right text-[#179642]">
                      {formatNumber(auditorStatement.priorItcCarryForward.igst)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-semibold text-[#179642]">
                      {formatINR(auditorStatement.priorItcCarryForward.total)}
                    </td>
                    <td className="px-4 py-2.5 text-right">-</td>
                  </tr>
                  <tr className="border-t-2 border-slate-300 bg-slate-100 font-extrabold">
                    <td className="px-4 py-3 font-sans text-slate-950">
                      FINAL NET GST CASH PAYABLE / (CLOSING ITC CREDIT)
                    </td>
                    <td className="px-4 py-3 text-right">-</td>
                    <td className="px-4 py-3 text-right">
                      {renderNetLabel(auditorStatement.finalPayableAfterPriorItc.cgst)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {renderNetLabel(auditorStatement.finalPayableAfterPriorItc.sgst)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {renderNetLabel(auditorStatement.finalPayableAfterPriorItc.igst)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {renderNetLabel(auditorStatement.finalPayableAfterPriorItc.total)}
                    </td>
                    <td className="px-4 py-3 text-right">-</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          {/* SECTION 2: GST SLAB-WISE BREAKUP */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
              <div className="border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-xs font-bold text-[#0B2A63]">
                2A. Outward Sales GST Slab Breakup (Net)
              </div>
              {auditorStatement.outwardByRate.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500">No sales entries in this period.</div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500">
                        <th className="px-3 py-2 font-semibold">GST %</th>
                        <th className="px-3 py-2 text-right font-semibold">Taxable</th>
                        <th className="px-3 py-2 text-right font-semibold">CGST</th>
                        <th className="px-3 py-2 text-right font-semibold">SGST</th>
                        <th className="px-3 py-2 text-right font-semibold">IGST</th>
                        <th className="px-3 py-2 text-right font-semibold">Total Tax</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                      {auditorStatement.outwardByRate.map((r) => (
                        <tr key={r.gstRate}>
                          <td className="px-3 py-2 font-bold">{r.gstRate}%</td>
                          <td className="px-3 py-2 text-right">{formatNumber(r.taxable)}</td>
                          <td className="px-3 py-2 text-right">{formatNumber(r.cgst)}</td>
                          <td className="px-3 py-2 text-right">{formatNumber(r.sgst)}</td>
                          <td className="px-3 py-2 text-right">{formatNumber(r.igst)}</td>
                          <td className="px-3 py-2 text-right font-bold text-[#0B2A63]">
                            {formatINR(r.totalTax)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
              <div className="border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-xs font-bold text-[#179642]">
                2B. Inward Purchase ITC Slab Breakup
              </div>
              {auditorStatement.inwardByRate.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500">No purchase entries in this period.</div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500">
                        <th className="px-3 py-2 font-semibold">GST %</th>
                        <th className="px-3 py-2 text-right font-semibold">Taxable</th>
                        <th className="px-3 py-2 text-right font-semibold">CGST</th>
                        <th className="px-3 py-2 text-right font-semibold">SGST</th>
                        <th className="px-3 py-2 text-right font-semibold">IGST</th>
                        <th className="px-3 py-2 text-right font-semibold">Total ITC</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                      {auditorStatement.inwardByRate.map((r) => (
                        <tr key={r.gstRate}>
                          <td className="px-3 py-2 font-bold">{r.gstRate}%</td>
                          <td className="px-3 py-2 text-right">{formatNumber(r.taxable)}</td>
                          <td className="px-3 py-2 text-right">{formatNumber(r.cgst)}</td>
                          <td className="px-3 py-2 text-right">{formatNumber(r.sgst)}</td>
                          <td className="px-3 py-2 text-right">{formatNumber(r.igst)}</td>
                          <td className="px-3 py-2 text-right font-bold text-[#179642]">
                            {formatINR(r.totalTax)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>

          {/* SECTION 3: GSTR-1 B2B INVOICES */}
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-5 py-3">
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                  3. GSTR-1 B2B Outward Invoice Register ({auditorStatement.b2bInvoices.length} Registered Buyer Bills)
                </h3>
                <p className="text-[11px] text-slate-500">
                  Party GSTIN, Invoice No, Date, Place of Supply &amp; Tax Breakup for Table 4A upload
                </p>
              </div>
              <div className="font-mono text-xs font-bold text-[#0B2A63]">
                B2B Total: {formatINR(auditorStatement.outwardB2b.grandTotal)}
              </div>
            </div>
            {auditorStatement.b2bInvoices.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                No B2B (GSTIN-registered) sale invoices in this period.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="px-3 py-2 font-semibold">#</th>
                      <th className="px-3 py-2 font-semibold">Buyer GSTIN</th>
                      <th className="px-3 py-2 font-semibold">Customer Name</th>
                      <th className="px-3 py-2 font-semibold">Invoice No</th>
                      <th className="px-3 py-2 font-semibold">Date</th>
                      <th className="px-3 py-2 font-semibold">POS</th>
                      <th className="px-3 py-2 text-right font-semibold">Taxable</th>
                      <th className="px-3 py-2 text-right font-semibold">CGST</th>
                      <th className="px-3 py-2 text-right font-semibold">SGST</th>
                      <th className="px-3 py-2 text-right font-semibold">IGST</th>
                      <th className="px-3 py-2 text-right font-semibold">Invoice Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {auditorStatement.b2bInvoices.map((inv, idx) => (
                      <tr key={inv.id} className="hover:bg-slate-50">
                        <td className="px-3 py-2 font-mono text-slate-400">{idx + 1}</td>
                        <td className="px-3 py-2 font-mono font-semibold text-slate-800">
                          {inv.partyGstin}
                        </td>
                        <td className="px-3 py-2 font-medium text-slate-900">{inv.partyName}</td>
                        <td className="px-3 py-2 font-mono font-semibold text-[#0B2A63]">
                          {inv.invoiceNo}
                        </td>
                        <td className="px-3 py-2 font-mono tabular-nums">
                          {formatDateDisplay(inv.date)}
                        </td>
                        <td className="px-3 py-2 font-mono">
                          {(inv.partyStateCode || db.company.stateCode || '33').padStart(2, '0')}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums">
                          {formatNumber(inv.taxableTotal)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums">
                          {formatNumber(inv.cgstTotal)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums">
                          {formatNumber(inv.sgstTotal)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums">
                          {formatNumber(inv.igstTotal)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono font-bold tabular-nums">
                          {formatINR(inv.grandTotal)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* SECTION 4: B2C SUMMARY & PURCHASE ITC REGISTER */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            <div className="overflow-hidden rounded-xl border border-slate-200 bg-white lg:col-span-5">
              <div className="border-b border-slate-200 bg-slate-50 px-4 py-3 text-xs font-bold uppercase tracking-wider text-slate-700">
                4. GSTR-1 B2C Summary (Table 7 · {auditorStatement.b2cInvoices.length} Bills)
              </div>
              {auditorStatement.b2cSummaryRows.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500">
                  No B2C (unregistered) sales in this period.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500">
                        <th className="px-3 py-2 font-semibold">State (POS)</th>
                        <th className="px-3 py-2 text-right font-semibold">GST %</th>
                        <th className="px-3 py-2 text-right font-semibold">Taxable</th>
                        <th className="px-3 py-2 text-right font-semibold">Total Tax</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                      {auditorStatement.b2cSummaryRows.map((b, i) => (
                        <tr key={`${b.placeOfSupply}_${b.gstRate}_${i}`}>
                          <td className="px-3 py-2 font-sans font-medium">{b.placeOfSupply}</td>
                          <td className="px-3 py-2 text-right">{b.gstRate}%</td>
                          <td className="px-3 py-2 text-right">{formatNumber(b.taxable)}</td>
                          <td className="px-3 py-2 text-right font-bold text-[#0B2A63]">
                            {formatINR(b.totalTax)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="overflow-hidden rounded-xl border border-slate-200 bg-white lg:col-span-7">
              <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-3">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-700">
                  5. Supplier Purchase ITC Register (GSTR-2B · {auditorStatement.purchaseBills.length} Bills)
                </span>
                <span className="font-mono text-xs font-bold text-[#179642]">
                  ITC: {formatINR(auditorStatement.inwardItc.totalTax)}
                </span>
              </div>
              {auditorStatement.purchaseBills.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500">
                  No supplier purchase bills recorded in this period.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500">
                        <th className="px-3 py-2 font-semibold">Supplier GSTIN</th>
                        <th className="px-3 py-2 font-semibold">Supplier</th>
                        <th className="px-3 py-2 font-semibold">Bill No</th>
                        <th className="px-3 py-2 font-semibold">Date</th>
                        <th className="px-3 py-2 text-right font-semibold">Taxable</th>
                        <th className="px-3 py-2 text-right font-semibold">Input GST</th>
                        <th className="px-3 py-2 text-right font-semibold">Bill Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {auditorStatement.purchaseBills.map((p) => (
                        <tr key={p.id} className="hover:bg-slate-50">
                          <td className="px-3 py-2 font-mono text-[11px]">{p.partyGstin || 'UNREG'}</td>
                          <td className="px-3 py-2 font-medium text-slate-900">{p.partyName}</td>
                          <td className="px-3 py-2 font-mono font-semibold">{p.supplierBillNo || p.entryNo}</td>
                          <td className="px-3 py-2 font-mono tabular-nums">{formatDateDisplay(p.date)}</td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums">
                            {formatNumber(p.taxableTotal)}
                          </td>
                          <td className="px-3 py-2 text-right font-mono font-bold text-[#179642] tabular-nums">
                            {formatNumber(p.cgstTotal + p.sgstTotal + p.igstTotal)}
                          </td>
                          <td className="px-3 py-2 text-right font-mono font-bold tabular-nums">
                            {formatINR(p.grandTotal)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>

          {/* SECTION 5: HSN SUMMARY FOR THE SELECTED PERIOD */}
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="border-b border-slate-200 bg-slate-50 px-5 py-3 text-xs font-bold uppercase tracking-wider text-slate-700">
              6. GSTR-1 Table 12 · HSN-wise Summary ({auditorStatement.periodLabel})
            </div>
            {auditorStatement.hsnRows.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                No HSN outward supplies recorded in this period.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="px-4 py-2 font-semibold">HSN Code</th>
                      <th className="px-4 py-2 text-right font-semibold">GST %</th>
                      <th className="px-4 py-2 text-right font-semibold">Net Qty</th>
                      <th className="px-4 py-2 text-right font-semibold">Taxable Value</th>
                      <th className="px-4 py-2 text-right font-semibold">CGST</th>
                      <th className="px-4 py-2 text-right font-semibold">SGST</th>
                      <th className="px-4 py-2 text-right font-semibold">IGST</th>
                      <th className="px-4 py-2 text-right font-semibold">Total Tax</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                    {auditorStatement.hsnRows.map((h) => (
                      <tr key={`${h.hsn}_${h.gstRate}`}>
                        <td className="px-4 py-2 font-bold text-slate-900">{h.hsn}</td>
                        <td className="px-4 py-2 text-right">{h.gstRate}%</td>
                        <td className="px-4 py-2 text-right">{h.qty}</td>
                        <td className="px-4 py-2 text-right">{formatINR(h.taxable)}</td>
                        <td className="px-4 py-2 text-right">{formatINR(h.cgst)}</td>
                        <td className="px-4 py-2 text-right">{formatINR(h.sgst)}</td>
                        <td className="px-4 py-2 text-right">{formatINR(h.igst)}</td>
                        <td className="px-4 py-2 text-right font-bold text-[#0B2A63]">
                          {formatINR(h.totalTax)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 4: HSN TAX SUMMARY                                                */}
      {/* ===================================================================== */}
      {tab === 'hsn' && (
        <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <th className="px-4 py-2.5 font-semibold">HSN Code</th>
                <th className="px-4 py-2.5 text-right font-semibold">GST Rate</th>
                <th className="px-4 py-2.5 text-right font-semibold">Net Billed Qty</th>
                <th className="px-4 py-2.5 text-right font-semibold">Taxable Value</th>
                <th className="px-4 py-2.5 text-right font-semibold">CGST</th>
                <th className="px-4 py-2.5 text-right font-semibold">SGST</th>
                <th className="px-4 py-2.5 text-right font-semibold">IGST</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {hsnSummary.map((h) => (
                <tr key={`${h.hsn}_${h.gstRate}`}>
                  <td className="px-4 py-2.5 font-mono font-semibold text-slate-900">{h.hsn}</td>
                  <td className="px-4 py-2.5 text-right font-mono">{h.gstRate}%</td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums">{h.qty}</td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                    {formatINR(h.taxable)}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                    {formatINR(h.cgst)}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                    {formatINR(h.sgst)}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                    {formatINR(h.igst)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 5: STOCK VALUATION                                                */}
      {/* ===================================================================== */}
      {tab === 'valuation' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs text-slate-500">Total Stock Value (Purchase Cost)</div>
              <div className="mt-1 font-mono text-lg font-bold text-[#0B2A63] tabular-nums">
                {formatINR(valuationRows.reduce((s, r) => s + r.purchaseVal, 0))}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs text-slate-500">Total Stock Value (PTR Sale Value)</div>
              <div className="mt-1 font-mono text-lg font-bold text-slate-900 tabular-nums">
                {formatINR(valuationRows.reduce((s, r) => s + r.ptrVal, 0))}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs text-slate-500">Total Stock Value (MRP)</div>
              <div className="mt-1 font-mono text-lg font-bold text-slate-900 tabular-nums">
                {formatINR(valuationRows.reduce((s, r) => s + r.mrpVal, 0))}
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <th className="px-4 py-2.5 font-semibold">Product</th>
                  <th className="px-4 py-2.5 font-semibold">Batch</th>
                  <th className="px-4 py-2.5 font-semibold">Expiry</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Stock Qty</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Purchase Val</th>
                  <th className="px-4 py-2.5 text-right font-semibold">PTR Value</th>
                  <th className="px-4 py-2.5 text-right font-semibold">MRP Value</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {valuationRows.map((v, idx) => (
                  <tr key={`${v.batchNo}_${idx}`}>
                    <td className="px-4 py-2.5 font-semibold text-slate-900">{v.itemName}</td>
                    <td className="px-4 py-2.5 font-mono">{v.batchNo}</td>
                    <td className="px-4 py-2.5 font-mono">{formatExpiryDisplay(v.expiry)}</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums">{v.qty}</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                      {formatINR(v.purchaseVal)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono font-semibold tabular-nums">
                      {formatINR(v.ptrVal)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                      {formatINR(v.mrpVal)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
