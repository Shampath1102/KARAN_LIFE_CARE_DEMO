import { jsPDF } from 'jspdf';
import { CompanyProfile } from '../types/erp';
import { formatDateDisplay, getIndianStateLabel } from '../utils/formatters';
import { AuditorGstStatement } from './auditorGstStatement';

function fmt(n: number): string {
  return Number(n || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function fmtSigned(n: number): string {
  if (Math.abs(n) < 0.01) return '0.00 (Settled)';
  if (n > 0) return `${fmt(n)} (Payable)`;
  return `${fmt(Math.abs(n))} (ITC Credit)`;
}

/**
 * Generates an A4 Landscape multi-section Auditor GST Filing Statement PDF
 * covering GSTR-3B Net Tax Computation, Slab-wise Breakup, GSTR-1 B2B & B2C,
 * Credit Notes, Purchase Input ITC Register (GSTR-2B), and HSN Table 12.
 */
export function downloadAuditorGstFilingPdf(
  stmt: AuditorGstStatement,
  company: CompanyProfile
): void {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageWidth = 297;
  const pageHeight = 210;
  const margin = 10;
  const usableW = pageWidth - margin * 2; // 277mm

  let y = 10;

  const drawPageFooter = () => {
    const pageCount = doc.getNumberOfPages();
    for (let i = 1; i <= pageCount; i++) {
      doc.setPage(i);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(100, 116, 139);
      doc.text(
        `${company.name} · GSTIN: ${company.gstin} · Auditor GST Filing Statement (${stmt.periodLabel})`,
        margin,
        pageHeight - 5
      );
      doc.text(`Page ${i} of ${pageCount}`, pageWidth - margin, pageHeight - 5, {
        align: 'right',
      });
    }
  };

  const ensureSpace = (needed: number) => {
    if (y + needed > pageHeight - 13) {
      doc.addPage();
      y = 12;
    }
  };

  const drawSectionTitle = (title: string, subtitle?: string) => {
    ensureSpace(14);
    doc.setFillColor(239, 246, 255);
    doc.setDrawColor(191, 219, 254);
    doc.rect(margin, y, usableW, subtitle ? 10.5 : 7, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(11, 42, 99);
    doc.text(title, margin + 3, y + 4.8);
    if (subtitle) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(71, 85, 105);
      doc.text(subtitle, margin + 3, y + 9);
    }
    y += subtitle ? 12.5 : 9;
  };

  // ==================== HEADER BANNER ====================
  doc.setFillColor(11, 42, 99);
  doc.rect(margin, y, usableW, 24, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(`${company.name} — AUDITOR GST FILING STATEMENT`, margin + 4, y + 7.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text(
    `GSTIN: ${company.gstin || '-'}   |   State: ${getIndianStateLabel(company.stateCode || '33')}   |   DL: ${company.dlNo1 || '-'}${company.dlNo2 ? ' / ' + company.dlNo2 : ''}   |   Ph: ${company.phone || '-'}`,
    margin + 4,
    y + 13.5
  );
  doc.text(
    `Return Period: ${stmt.periodLabel} (${formatDateDisplay(stmt.fromDate)} to ${formatDateDisplay(stmt.toDate)})   |   Generated: ${new Date().toLocaleString()}`,
    margin + 4,
    y + 19.5
  );
  y += 28;

  // ==================== 1. GSTR-3B NET FILING COMPUTATION ====================
  drawSectionTitle(
    '1. GSTR-3B Executive Filing Summary (Output Tax vs Input ITC & Net Tax Payable)',
    'Summary for monthly GSTR-3B portal entry including carried-forward ITC credit from prior periods'
  );

  // Table 1 Header
  const col3b = {
    desc: margin + 3,
    taxable: margin + 108,
    cgst: margin + 138,
    sgst: margin + 168,
    igst: margin + 198,
    totalTax: margin + 232,
    grand: pageWidth - margin - 3,
  };

  doc.setFillColor(241, 245, 249);
  doc.setDrawColor(148, 163, 184);
  doc.rect(margin, y, usableW, 6.5, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.setTextColor(15, 23, 42);
  doc.text('Particulars / Return Table', col3b.desc, y + 4.3);
  doc.text('Taxable Value', col3b.taxable, y + 4.3, { align: 'right' });
  doc.text('CGST', col3b.cgst, y + 4.3, { align: 'right' });
  doc.text('SGST', col3b.sgst, y + 4.3, { align: 'right' });
  doc.text('IGST', col3b.igst, y + 4.3, { align: 'right' });
  doc.text('Total GST', col3b.totalTax, y + 4.3, { align: 'right' });
  doc.text('Invoice Value', col3b.grand, y + 4.3, { align: 'right' });
  y += 6.5;

  const gstr3bRows = [
    {
      label: `3.1(a) B2B Outward Supplies (${stmt.outwardB2b.count} GSTIN Invoices)`,
      taxable: fmt(stmt.outwardB2b.taxable),
      cgst: fmt(stmt.outwardB2b.cgst),
      sgst: fmt(stmt.outwardB2b.sgst),
      igst: fmt(stmt.outwardB2b.igst),
      totalTax: fmt(stmt.outwardB2b.totalTax),
      grand: fmt(stmt.outwardB2b.grandTotal),
      bold: false,
      highlight: 'none' as const,
    },
    {
      label: `3.1(a) B2C Outward Supplies (${stmt.outwardB2c.count} Retail / Unreg. Invoices)`,
      taxable: fmt(stmt.outwardB2c.taxable),
      cgst: fmt(stmt.outwardB2c.cgst),
      sgst: fmt(stmt.outwardB2c.sgst),
      igst: fmt(stmt.outwardB2c.igst),
      totalTax: fmt(stmt.outwardB2c.totalTax),
      grand: fmt(stmt.outwardB2c.grandTotal),
      bold: false,
      highlight: 'none' as const,
    },
    {
      label: `Less: Credit Notes / Sales Returns (${stmt.outwardCreditNotes.count} Notes)`,
      taxable: `-${fmt(stmt.outwardCreditNotes.taxable)}`,
      cgst: `-${fmt(stmt.outwardCreditNotes.cgst)}`,
      sgst: `-${fmt(stmt.outwardCreditNotes.sgst)}`,
      igst: `-${fmt(stmt.outwardCreditNotes.igst)}`,
      totalTax: `-${fmt(stmt.outwardCreditNotes.totalTax)}`,
      grand: `-${fmt(stmt.outwardCreditNotes.grandTotal)}`,
      bold: false,
      highlight: 'none' as const,
    },
    {
      label: 'NET OUTWARD TAX LIABILITY (Table 3.1 Total)',
      taxable: fmt(stmt.outwardNet.taxable),
      cgst: fmt(stmt.outwardNet.cgst),
      sgst: fmt(stmt.outwardNet.sgst),
      igst: fmt(stmt.outwardNet.igst),
      totalTax: fmt(stmt.outwardNet.totalTax),
      grand: fmt(stmt.outwardNet.grandTotal),
      bold: true,
      highlight: 'blue' as const,
    },
    {
      label: `4. Less: Eligible Input Tax Credit — Current Period Purchases (${stmt.inwardItc.count} Bills)`,
      taxable: fmt(stmt.inwardItc.taxable),
      cgst: fmt(stmt.inwardItc.cgst),
      sgst: fmt(stmt.inwardItc.sgst),
      igst: fmt(stmt.inwardItc.igst),
      totalTax: fmt(stmt.inwardItc.totalTax),
      grand: fmt(stmt.inwardItc.grandTotal),
      bold: true,
      highlight: 'green' as const,
    },
    {
      label: 'Current Period Net GST (Output Liability minus Current Input ITC)',
      taxable: '-',
      cgst: fmtSigned(stmt.netCurrentMonth.cgst),
      sgst: fmtSigned(stmt.netCurrentMonth.sgst),
      igst: fmtSigned(stmt.netCurrentMonth.igst),
      totalTax: fmtSigned(stmt.netCurrentMonth.total),
      grand: '-',
      bold: true,
      highlight: 'slate' as const,
    },
    {
      label: 'Less: Opening Excess ITC Credit Carried Forward from Prior Months',
      taxable: '-',
      cgst: fmt(stmt.priorItcCarryForward.cgst),
      sgst: fmt(stmt.priorItcCarryForward.sgst),
      igst: fmt(stmt.priorItcCarryForward.igst),
      totalTax: fmt(stmt.priorItcCarryForward.total),
      grand: '-',
      bold: false,
      highlight: 'none' as const,
    },
    {
      label: 'FINAL NET GST CASH PAYABLE / (CLOSING ITC CREDIT)',
      taxable: '-',
      cgst: fmtSigned(stmt.finalPayableAfterPriorItc.cgst),
      sgst: fmtSigned(stmt.finalPayableAfterPriorItc.sgst),
      igst: fmtSigned(stmt.finalPayableAfterPriorItc.igst),
      totalTax: fmtSigned(stmt.finalPayableAfterPriorItc.total),
      grand: '-',
      bold: true,
      highlight: 'slate' as const,
    },
  ];

  for (const r of gstr3bRows) {
    ensureSpace(6.5);
    if (r.highlight === 'blue') doc.setFillColor(239, 246, 255);
    else if (r.highlight === 'green') doc.setFillColor(236, 253, 245);
    else if (r.highlight === 'slate') doc.setFillColor(226, 232, 240);
    else doc.setFillColor(255, 255, 255);

    doc.setDrawColor(226, 232, 240);
    doc.rect(margin, y, usableW, 6, 'FD');
    doc.setFont('helvetica', r.bold ? 'bold' : 'normal');
    doc.setFontSize(7.6);
    doc.setTextColor(15, 23, 42);
    doc.text(r.label, col3b.desc, y + 4.1);
    doc.text(r.taxable, col3b.taxable, y + 4.1, { align: 'right' });
    doc.text(r.cgst, col3b.cgst, y + 4.1, { align: 'right' });
    doc.text(r.sgst, col3b.sgst, y + 4.1, { align: 'right' });
    doc.text(r.igst, col3b.igst, y + 4.1, { align: 'right' });
    doc.text(r.totalTax, col3b.totalTax, y + 4.1, { align: 'right' });
    doc.text(r.grand, col3b.grand, y + 4.1, { align: 'right' });
    y += 6;
  }
  y += 5;

  // ==================== 2. GST RATE / SLAB-WISE BREAKUP ====================
  drawSectionTitle(
    '2. GST Rate / Slab-wise Breakup (Outward Sales vs Inward Purchases)',
    'Grouped by 0%, 5%, 12%, 18%, 28% GST slabs for easy verification'
  );

  const halfW = (usableW - 6) / 2;
  const drawRateTable = (
    title: string,
    buckets: typeof stmt.outwardByRate,
    startX: number,
    startY: number
  ): number => {
    let curY = startY;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    doc.setTextColor(11, 42, 99);
    doc.text(title, startX, curY);
    curY += 3;

    doc.setFillColor(241, 245, 249);
    doc.setDrawColor(148, 163, 184);
    doc.rect(startX, curY, halfW, 5.8, 'FD');
    doc.setFontSize(7.4);
    doc.setTextColor(15, 23, 42);
    doc.text('GST %', startX + 2, curY + 4);
    doc.text('Taxable', startX + 38, curY + 4, { align: 'right' });
    doc.text('CGST', startX + 64, curY + 4, { align: 'right' });
    doc.text('SGST', startX + 90, curY + 4, { align: 'right' });
    doc.text('IGST', startX + 112, curY + 4, { align: 'right' });
    doc.text('Total Tax', startX + halfW - 2, curY + 4, { align: 'right' });
    curY += 5.8;

    doc.setFont('helvetica', 'normal');
    if (buckets.length === 0) {
      doc.setTextColor(100, 116, 139);
      doc.text('No entries in this period', startX + 2, curY + 4.2);
      curY += 6;
    } else {
      for (const b of buckets) {
        doc.setDrawColor(226, 232, 240);
        doc.rect(startX, curY, halfW, 5.2, 'D');
        doc.setTextColor(15, 23, 42);
        doc.text(`${b.gstRate}%`, startX + 2, curY + 3.7);
        doc.text(fmt(b.taxable), startX + 38, curY + 3.7, { align: 'right' });
        doc.text(fmt(b.cgst), startX + 64, curY + 3.7, { align: 'right' });
        doc.text(fmt(b.sgst), startX + 90, curY + 3.7, { align: 'right' });
        doc.text(fmt(b.igst), startX + 112, curY + 3.7, { align: 'right' });
        doc.text(fmt(b.totalTax), startX + halfW - 2, curY + 3.7, { align: 'right' });
        curY += 5.2;
      }
    }
    return curY;
  };

  ensureSpace(36);
  const yAfterOutSlab = drawRateTable(
    'Outward Sales (Net of Credit Notes)',
    stmt.outwardByRate,
    margin,
    y
  );
  const yAfterInSlab = drawRateTable(
    'Inward Purchases (Input ITC)',
    stmt.inwardByRate,
    margin + halfW + 6,
    y
  );
  y = Math.max(yAfterOutSlab, yAfterInSlab) + 6;

  // ==================== 3. GSTR-1 B2B INVOICE REGISTER ====================
  drawSectionTitle(
    `3. GSTR-1 B2B Outward Invoices — Registered Buyers (${stmt.b2bInvoices.length} Invoices)`,
    'Invoice-wise & GSTIN-wise details required for GSTR-1 Table 4A'
  );

  const drawB2bHeader = () => {
    doc.setFillColor(241, 245, 249);
    doc.setDrawColor(148, 163, 184);
    doc.rect(margin, y, usableW, 6, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.4);
    doc.setTextColor(15, 23, 42);
    doc.text('#', margin + 2, y + 4.1);
    doc.text('Buyer GSTIN', margin + 10, y + 4.1);
    doc.text('Customer Name', margin + 45, y + 4.1);
    doc.text('Invoice No', margin + 114, y + 4.1);
    doc.text('Date', margin + 148, y + 4.1);
    doc.text('POS', margin + 170, y + 4.1);
    doc.text('Taxable', margin + 206, y + 4.1, { align: 'right' });
    doc.text('CGST', margin + 224, y + 4.1, { align: 'right' });
    doc.text('SGST', margin + 242, y + 4.1, { align: 'right' });
    doc.text('IGST', margin + 258, y + 4.1, { align: 'right' });
    doc.text('Inv Total', pageWidth - margin - 2, y + 4.1, { align: 'right' });
    y += 6;
  };

  if (stmt.b2bInvoices.length === 0) {
    ensureSpace(8);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text('No B2B (GSTIN-registered) sale invoices in this period.', margin + 3, y + 4);
    y += 9;
  } else {
    drawB2bHeader();
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.3);
    stmt.b2bInvoices.forEach((inv, idx) => {
      if (y + 6 > pageHeight - 13) {
        doc.addPage();
        y = 12;
        drawB2bHeader();
      }
      if (idx % 2 === 1) {
        doc.setFillColor(248, 250, 252);
        doc.rect(margin, y, usableW, 5.2, 'F');
      }
      doc.setTextColor(15, 23, 42);
      doc.text(String(idx + 1), margin + 2, y + 3.7);
      doc.text((inv.partyGstin || '').toUpperCase().slice(0, 15), margin + 10, y + 3.7);
      doc.text((inv.partyName || '').slice(0, 34), margin + 45, y + 3.7);
      doc.text(inv.invoiceNo.slice(0, 18), margin + 114, y + 3.7);
      doc.text(formatDateDisplay(inv.date), margin + 148, y + 3.7);
      doc.text((inv.partyStateCode || company.stateCode || '33').padStart(2, '0'), margin + 170, y + 3.7);
      doc.text(fmt(inv.taxableTotal), margin + 206, y + 3.7, { align: 'right' });
      doc.text(fmt(inv.cgstTotal), margin + 224, y + 3.7, { align: 'right' });
      doc.text(fmt(inv.sgstTotal), margin + 242, y + 3.7, { align: 'right' });
      doc.text(fmt(inv.igstTotal), margin + 258, y + 3.7, { align: 'right' });
      doc.setFont('helvetica', 'bold');
      doc.text(fmt(inv.grandTotal), pageWidth - margin - 2, y + 3.7, { align: 'right' });
      doc.setFont('helvetica', 'normal');
      y += 5.2;
    });
    ensureSpace(7);
    doc.setFillColor(226, 232, 240);
    doc.rect(margin, y, usableW, 5.8, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.6);
    doc.setTextColor(11, 42, 99);
    doc.text(`B2B TOTAL (${stmt.b2bInvoices.length} Invoices)`, margin + 10, y + 4);
    doc.text(fmt(stmt.outwardB2b.taxable), margin + 206, y + 4, { align: 'right' });
    doc.text(fmt(stmt.outwardB2b.cgst), margin + 224, y + 4, { align: 'right' });
    doc.text(fmt(stmt.outwardB2b.sgst), margin + 242, y + 4, { align: 'right' });
    doc.text(fmt(stmt.outwardB2b.igst), margin + 258, y + 4, { align: 'right' });
    doc.text(fmt(stmt.outwardB2b.grandTotal), pageWidth - margin - 2, y + 4, { align: 'right' });
    y += 9;
  }

  // ==================== 4. GSTR-1 B2C SUMMARY & CREDIT NOTES ====================
  drawSectionTitle(
    `4. GSTR-1 B2C Summary (Table 7) & Credit Notes (${stmt.b2cInvoices.length} B2C Bills, ${stmt.creditNotes.length} Credit Notes)`
  );

  if (stmt.b2cSummaryRows.length === 0) {
    ensureSpace(7);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text('No B2C (unregistered buyer) sales in this period.', margin + 3, y + 4);
    y += 8;
  } else {
    ensureSpace(14);
    doc.setFillColor(241, 245, 249);
    doc.setDrawColor(148, 163, 184);
    doc.rect(margin, y, usableW, 6, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(15, 23, 42);
    doc.text('Place of Supply (State)', margin + 3, y + 4.1);
    doc.text('GST Rate %', margin + 96, y + 4.1, { align: 'right' });
    doc.text('Taxable Value', margin + 142, y + 4.1, { align: 'right' });
    doc.text('CGST', margin + 178, y + 4.1, { align: 'right' });
    doc.text('SGST', margin + 214, y + 4.1, { align: 'right' });
    doc.text('IGST', margin + 246, y + 4.1, { align: 'right' });
    doc.text('Total Tax', pageWidth - margin - 3, y + 4.1, { align: 'right' });
    y += 6;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.4);
    for (const r of stmt.b2cSummaryRows) {
      ensureSpace(6);
      doc.setDrawColor(226, 232, 240);
      doc.rect(margin, y, usableW, 5.2, 'D');
      doc.setTextColor(15, 23, 42);
      doc.text(r.placeOfSupply, margin + 3, y + 3.7);
      doc.text(`${r.gstRate}%`, margin + 96, y + 3.7, { align: 'right' });
      doc.text(fmt(r.taxable), margin + 142, y + 3.7, { align: 'right' });
      doc.text(fmt(r.cgst), margin + 178, y + 3.7, { align: 'right' });
      doc.text(fmt(r.sgst), margin + 214, y + 3.7, { align: 'right' });
      doc.text(fmt(r.igst), margin + 246, y + 3.7, { align: 'right' });
      doc.text(fmt(r.totalTax), pageWidth - margin - 3, y + 3.7, { align: 'right' });
      y += 5.2;
    }
    y += 5;
  }

  if (stmt.creditNotes.length > 0) {
    ensureSpace(14);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    doc.setTextColor(180, 83, 9);
    doc.text(`Credit Notes / Sales Returns (${stmt.creditNotes.length})`, margin, y + 3);
    y += 5;
    doc.setFillColor(254, 243, 199);
    doc.rect(margin, y, usableW, 5.8, 'F');
    doc.setFontSize(7.4);
    doc.setTextColor(15, 23, 42);
    doc.text('Credit Note No', margin + 3, y + 4);
    doc.text('Date', margin + 40, y + 4);
    doc.text('Party Name & GSTIN', margin + 68, y + 4);
    doc.text('Taxable', margin + 178, y + 4, { align: 'right' });
    doc.text('CGST', margin + 206, y + 4, { align: 'right' });
    doc.text('SGST', margin + 232, y + 4, { align: 'right' });
    doc.text('IGST', margin + 254, y + 4, { align: 'right' });
    doc.text('Total', pageWidth - margin - 3, y + 4, { align: 'right' });
    y += 5.8;
    doc.setFont('helvetica', 'normal');
    for (const cn of stmt.creditNotes) {
      ensureSpace(5.5);
      doc.text(cn.invoiceNo, margin + 3, y + 3.7);
      doc.text(formatDateDisplay(cn.date), margin + 40, y + 3.7);
      doc.text(
        `${cn.partyName.slice(0, 32)} (${cn.partyGstin || 'B2C'})`,
        margin + 68,
        y + 3.7
      );
      doc.text(fmt(cn.taxableTotal), margin + 178, y + 3.7, { align: 'right' });
      doc.text(fmt(cn.cgstTotal), margin + 206, y + 3.7, { align: 'right' });
      doc.text(fmt(cn.sgstTotal), margin + 232, y + 3.7, { align: 'right' });
      doc.text(fmt(cn.igstTotal), margin + 254, y + 3.7, { align: 'right' });
      doc.text(fmt(cn.grandTotal), pageWidth - margin - 3, y + 3.7, { align: 'right' });
      y += 5.2;
    }
    y += 5;
  }

  // ==================== 5. PURCHASE ITC REGISTER (GSTR-2B RECONCILIATION) ====================
  drawSectionTitle(
    `5. Supplier Purchase Bills — Input Tax Credit Register (${stmt.purchaseBills.length} Bills)`,
    'For GSTR-2B / 2A reconciliation and claiming eligible Input Tax Credit'
  );

  const drawPurchHeader = () => {
    doc.setFillColor(241, 245, 249);
    doc.setDrawColor(148, 163, 184);
    doc.rect(margin, y, usableW, 6, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.4);
    doc.setTextColor(15, 23, 42);
    doc.text('#', margin + 2, y + 4.1);
    doc.text('Supplier GSTIN', margin + 10, y + 4.1);
    doc.text('Supplier Name', margin + 45, y + 4.1);
    doc.text('Supplier Bill No', margin + 114, y + 4.1);
    doc.text('Bill Date', margin + 152, y + 4.1);
    doc.text('Taxable', margin + 196, y + 4.1, { align: 'right' });
    doc.text('CGST', margin + 216, y + 4.1, { align: 'right' });
    doc.text('SGST', margin + 236, y + 4.1, { align: 'right' });
    doc.text('IGST', margin + 254, y + 4.1, { align: 'right' });
    doc.text('Bill Total', pageWidth - margin - 2, y + 4.1, { align: 'right' });
    y += 6;
  };

  if (stmt.purchaseBills.length === 0) {
    ensureSpace(8);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text('No supplier purchase bills recorded in this period.', margin + 3, y + 4);
    y += 9;
  } else {
    drawPurchHeader();
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.3);
    stmt.purchaseBills.forEach((p, idx) => {
      if (y + 6 > pageHeight - 13) {
        doc.addPage();
        y = 12;
        drawPurchHeader();
      }
      if (idx % 2 === 1) {
        doc.setFillColor(248, 250, 252);
        doc.rect(margin, y, usableW, 5.2, 'F');
      }
      doc.setTextColor(15, 23, 42);
      doc.text(String(idx + 1), margin + 2, y + 3.7);
      doc.text((p.partyGstin || 'UNREG').toUpperCase().slice(0, 15), margin + 10, y + 3.7);
      doc.text((p.partyName || '').slice(0, 34), margin + 45, y + 3.7);
      doc.text((p.supplierBillNo || p.entryNo).slice(0, 18), margin + 114, y + 3.7);
      doc.text(formatDateDisplay(p.date), margin + 152, y + 3.7);
      doc.text(fmt(p.taxableTotal), margin + 196, y + 3.7, { align: 'right' });
      doc.text(fmt(p.cgstTotal), margin + 216, y + 3.7, { align: 'right' });
      doc.text(fmt(p.sgstTotal), margin + 236, y + 3.7, { align: 'right' });
      doc.text(fmt(p.igstTotal), margin + 254, y + 3.7, { align: 'right' });
      doc.setFont('helvetica', 'bold');
      doc.text(fmt(p.grandTotal), pageWidth - margin - 2, y + 3.7, { align: 'right' });
      doc.setFont('helvetica', 'normal');
      y += 5.2;
    });
    ensureSpace(7);
    doc.setFillColor(236, 253, 245);
    doc.rect(margin, y, usableW, 5.8, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.6);
    doc.setTextColor(23, 150, 66);
    doc.text(`INPUT ITC TOTAL (${stmt.purchaseBills.length} Supplier Bills)`, margin + 10, y + 4);
    doc.text(fmt(stmt.inwardItc.taxable), margin + 196, y + 4, { align: 'right' });
    doc.text(fmt(stmt.inwardItc.cgst), margin + 216, y + 4, { align: 'right' });
    doc.text(fmt(stmt.inwardItc.sgst), margin + 236, y + 4, { align: 'right' });
    doc.text(fmt(stmt.inwardItc.igst), margin + 254, y + 4, { align: 'right' });
    doc.text(fmt(stmt.inwardItc.grandTotal), pageWidth - margin - 2, y + 4, { align: 'right' });
    y += 9;
  }

  // ==================== 6. GSTR-1 TABLE 12 HSN SUMMARY ====================
  drawSectionTitle(
    `6. HSN-wise Summary of Outward Supplies — GSTR-1 Table 12 (${stmt.hsnRows.length} HSN Groups)`
  );

  const drawHsnHeader = () => {
    doc.setFillColor(241, 245, 249);
    doc.setDrawColor(148, 163, 184);
    doc.rect(margin, y, usableW, 6, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(15, 23, 42);
    doc.text('HSN Code', margin + 3, y + 4.1);
    doc.text('GST %', margin + 52, y + 4.1, { align: 'right' });
    doc.text('Net Billed Qty', margin + 94, y + 4.1, { align: 'right' });
    doc.text('Taxable Value', margin + 146, y + 4.1, { align: 'right' });
    doc.text('CGST', margin + 184, y + 4.1, { align: 'right' });
    doc.text('SGST', margin + 220, y + 4.1, { align: 'right' });
    doc.text('IGST', margin + 250, y + 4.1, { align: 'right' });
    doc.text('Total Tax', pageWidth - margin - 3, y + 4.1, { align: 'right' });
    y += 6;
  };

  if (stmt.hsnRows.length === 0) {
    ensureSpace(8);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text('No HSN outward entries in this period.', margin + 3, y + 4);
    y += 9;
  } else {
    drawHsnHeader();
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.4);
    for (const h of stmt.hsnRows) {
      if (y + 6 > pageHeight - 13) {
        doc.addPage();
        y = 12;
        drawHsnHeader();
      }
      doc.setDrawColor(226, 232, 240);
      doc.rect(margin, y, usableW, 5.2, 'D');
      doc.setTextColor(15, 23, 42);
      doc.text(h.hsn, margin + 3, y + 3.7);
      doc.text(`${h.gstRate}%`, margin + 52, y + 3.7, { align: 'right' });
      doc.text(String(h.qty), margin + 94, y + 3.7, { align: 'right' });
      doc.text(fmt(h.taxable), margin + 146, y + 3.7, { align: 'right' });
      doc.text(fmt(h.cgst), margin + 184, y + 3.7, { align: 'right' });
      doc.text(fmt(h.sgst), margin + 220, y + 3.7, { align: 'right' });
      doc.text(fmt(h.igst), margin + 250, y + 3.7, { align: 'right' });
      doc.text(fmt(h.totalTax), pageWidth - margin - 3, y + 3.7, { align: 'right' });
      y += 5.2;
    }
    y += 8;
  }

  // ==================== SIGNATORY BLOCK ====================
  ensureSpace(16);
  doc.setDrawColor(203, 213, 225);
  doc.line(margin, y, pageWidth - margin, y);
  y += 5;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  doc.text(
    'Declaration: Certified that the outward sales, credit notes, and supplier purchase ITC figures above match recorded tax invoices for GST filing.',
    margin,
    y
  );
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(11, 42, 99);
  doc.text(`For ${company.name} (Authorised Signatory)`, pageWidth - margin, y + 7, {
    align: 'right',
  });

  drawPageFooter();
  const fileTag = stmt.periodKey === 'custom' ? `${stmt.fromDate}_to_${stmt.toDate}` : stmt.periodKey;
  doc.save(`Karan_Auditor_GST_Filing_Statement_${fileTag}.pdf`);
}
