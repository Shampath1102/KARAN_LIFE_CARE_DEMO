import { jsPDF } from 'jspdf';
import {
  CompanyProfile,
  StockWriteOff,
  WriteOffActionType,
  WriteOffReason,
} from '../types/erp';
import { formatDateDisplay, formatExpiryDisplay } from '../utils/formatters';

function fmtRs(n: number): string {
  return `Rs. ${Number(n || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function getWriteOffReasonLabel(reason: WriteOffReason): string {
  switch (reason) {
    case 'expired':
      return 'Expired';
    case 'short-expiry':
      return 'Short Expiry';
    case 'damaged':
      return 'Damaged Goods';
    default:
      return 'Other Write-Off';
  }
}

export function getWriteOffActionLabel(action: WriteOffActionType): string {
  switch (action) {
    case 'delete-product':
      return 'Product Deleted';
    case 'delete-batch':
      return 'Batch Deleted';
    default:
      return 'Qty Adjusted';
  }
}

function drawBanner(
  doc: jsPDF,
  company: CompanyProfile,
  title: string,
  subtitle: string,
  pageWidth: number,
  margin: number
): number {
  const y = 10;
  doc.setFillColor(11, 42, 99);
  doc.rect(margin, y, pageWidth - margin * 2, 22, 'F');
  doc.setFillColor(244, 174, 26); // Gold brand accent strip
  doc.rect(margin, y, 3, 22, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12.5);
  doc.text(`${company.name} — ${title}`, margin + 6, y + 7.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.text(
    `GSTIN: ${company.gstin || '-'}  |  DL: ${company.dlNo1 || '-'}${
      company.dlNo2 ? ' / ' + company.dlNo2 : ''
    }  |  Ph: ${company.phone || '-'}`,
    margin + 6,
    y + 13.5
  );
  doc.text(subtitle, margin + 6, y + 18.8);

  return y + 26;
}

function addPageFooters(doc: jsPDF, companyName: string, label: string, margin: number): void {
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const totalPages = doc.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    doc.setDrawColor(226, 232, 240);
    doc.line(margin, pageHeight - 10, pageWidth - margin, pageHeight - 10);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(`${companyName} ERP — ${label}`, margin, pageHeight - 6);
    doc.text(`Page ${i} of ${totalPages}`, pageWidth - margin, pageHeight - 6, {
      align: 'right',
    });
  }
}

/**
 * Generates an A4 Landscape PDF Statement for Expiry / Damaged Goods write-offs
 * covering the filtered activity log, reason-wise summary, before/after stock impact,
 * and financial loss at Purchase Rate, PTR, and MRP.
 */
export function downloadWriteOffActivityPdf(
  entries: StockWriteOff[],
  company: CompanyProfile,
  options?: {
    fromDate?: string;
    toDate?: string;
    filterLabel?: string;
    title?: string;
    fileName?: string;
  }
): void {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageWidth = 297;
  const pageHeight = 210;
  const margin = 10;
  const usableW = pageWidth - margin * 2; // 277mm

  const dateRangeLabel =
    options?.fromDate && options?.toDate
      ? `Period: ${formatDateDisplay(options.fromDate)} to ${formatDateDisplay(options.toDate)}`
      : options?.fromDate
      ? `From: ${formatDateDisplay(options.fromDate)}`
      : options?.toDate
      ? `Up to: ${formatDateDisplay(options.toDate)}`
      : 'All Recorded Activity';

  const subtitle = `${dateRangeLabel}${
    options?.filterLabel ? `  |  ${options.filterLabel}` : ''
  }  |  Generated: ${new Date().toLocaleString()}`;

  let y = drawBanner(
    doc,
    company,
    options?.title || 'EXPIRY / DAMAGED GOODS WRITE-OFF STATEMENT',
    subtitle,
    pageWidth,
    margin
  );

  // Totals
  const uniqueItems = new Set(entries.map((e) => e.itemId)).size;
  const totalPurQty = entries.reduce((s, e) => s + (Number(e.qtyWrittenOff) || 0), 0);
  const totalFreeQty = entries.reduce((s, e) => s + (Number(e.freeQtyWrittenOff) || 0), 0);
  const totalUnits = entries.reduce((s, e) => s + (Number(e.totalQtyWrittenOff) || 0), 0);
  const totalLossPur = entries.reduce((s, e) => s + (Number(e.lossPurchaseValue) || 0), 0);
  const totalLossPtr = entries.reduce((s, e) => s + (Number(e.lossPtrValue) || 0), 0);
  const totalLossMrp = entries.reduce((s, e) => s + (Number(e.lossMrpValue) || 0), 0);

  // KPI Summary Strip
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.rect(margin, y, usableW, 15, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text(`Entries: ${entries.length}`, margin + 4, y + 5.8);
  doc.text(`Products Affected: ${uniqueItems}`, margin + 44, y + 5.8);
  doc.text(
    `Total Written Off: ${totalUnits} units (${totalPurQty} Pur + ${totalFreeQty} Free)`,
    margin + 98,
    y + 5.8
  );

  doc.setTextColor(185, 28, 28);
  doc.text(`Loss @ Pur. Rate: ${fmtRs(totalLossPur)}`, margin + 4, y + 11.8);
  doc.setTextColor(11, 42, 99);
  doc.text(`Loss @ PTR: ${fmtRs(totalLossPtr)}`, margin + 88, y + 11.8);
  doc.setTextColor(71, 85, 105);
  doc.text(`Loss @ MRP: ${fmtRs(totalLossMrp)}`, margin + 170, y + 11.8);

  y += 19;

  // Reason-wise breakdown strip
  const reasons: WriteOffReason[] = ['expired', 'short-expiry', 'damaged', 'other'];
  const activeReasons = reasons
    .map((r) => {
      const subset = entries.filter((e) => e.reason === r);
      return {
        reason: r,
        count: subset.length,
        units: subset.reduce((s, e) => s + e.totalQtyWrittenOff, 0),
        purVal: subset.reduce((s, e) => s + e.lossPurchaseValue, 0),
        ptrVal: subset.reduce((s, e) => s + e.lossPtrValue, 0),
      };
    })
    .filter((r) => r.count > 0);

  if (activeReasons.length > 0) {
    const colW = usableW / activeReasons.length;
    activeReasons.forEach((rb, idx) => {
      const bx = margin + idx * colW;
      doc.setFillColor(241, 245, 249);
      doc.setDrawColor(203, 213, 225);
      doc.rect(bx, y, colW - 1.5, 11.5, 'FD');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.6);
      doc.setTextColor(15, 23, 42);
      doc.text(
        `${getWriteOffReasonLabel(rb.reason)} (${rb.count} record${rb.count === 1 ? '' : 's'})`,
        bx + 3,
        y + 4.4
      );
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.4);
      doc.setTextColor(71, 85, 105);
      doc.text(
        `${rb.units} units  |  Pur: ${fmtRs(rb.purVal)}  |  PTR: ${fmtRs(rb.ptrVal)}`,
        bx + 3,
        y + 9.2
      );
    });
    y += 15.5;
  }

  // Table Columns within 277mm
  const colX = {
    sno: margin + 2,
    ref: margin + 10,
    date: margin + 35,
    product: margin + 56,
    batchExp: margin + 114,
    action: margin + 146,
    reason: margin + 170,
    prev: margin + 199,
    writtenOff: margin + 218,
    remaining: margin + 236,
    lossPur: margin + 257,
    lossPtr: pageWidth - margin - 2,
  };

  const drawHeader = () => {
    doc.setFillColor(226, 232, 240);
    doc.setDrawColor(148, 163, 184);
    doc.rect(margin, y - 4, usableW, 6.8, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.4);
    doc.setTextColor(15, 23, 42);
    doc.text('#', colX.sno, y + 0.5);
    doc.text('Ref No', colX.ref, y + 0.5);
    doc.text('Date', colX.date, y + 0.5);
    doc.text('Product & Packing', colX.product, y + 0.5);
    doc.text('Batch / Exp', colX.batchExp, y + 0.5);
    doc.text('Action', colX.action, y + 0.5);
    doc.text('Reason', colX.reason, y + 0.5);
    doc.text('Prev', colX.prev, y + 0.5, { align: 'right' });
    doc.text('Removed', colX.writtenOff, y + 0.5, { align: 'right' });
    doc.text('Rem.', colX.remaining, y + 0.5, { align: 'right' });
    doc.text('Loss (Pur.)', colX.lossPur, y + 0.5, { align: 'right' });
    doc.text('Loss (PTR)', colX.lossPtr, y + 0.5, { align: 'right' });
    y += 6.2;
  };

  const ensureSpace = (needed: number, redraw = true) => {
    if (y + needed > pageHeight - 16) {
      doc.addPage();
      y = 14;
      if (redraw) drawHeader();
    }
  };

  drawHeader();

  if (entries.length === 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    doc.text('No expiry or damaged goods write-off records match the selected filters.', margin + 4, y + 5);
    y += 12;
  } else {
    entries.forEach((e, idx) => {
      const hasNote = Boolean(e.notes && e.notes.trim());
      ensureSpace(hasNote ? 10 : 6.5);
      if (idx % 2 === 1) {
        doc.setFillColor(248, 250, 252);
        doc.rect(margin, y - 3.6, usableW, hasNote ? 8.8 : 5.4, 'F');
      }

      const prevTotal = (Number(e.prevQty) || 0) + (Number(e.prevFreeQty) || 0);
      const remTotal = (Number(e.remainingQty) || 0) + (Number(e.remainingFreeQty) || 0);
      const prodLabel = e.packing ? `${e.itemName} (${e.packing})` : e.itemName;
      const batchLabel =
        e.batchNo === '-' ? 'No Batches' : `${e.batchNo} · ${formatExpiryDisplay(e.expiry)}`;

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.2);
      doc.setTextColor(15, 23, 42);
      doc.text(String(idx + 1), colX.sno, y);
      doc.setFont('courier', 'bold');
      doc.text(e.refNo, colX.ref, y);
      doc.setFont('helvetica', 'normal');
      doc.text(formatDateDisplay(e.date), colX.date, y);
      doc.setFont('helvetica', 'bold');
      doc.text(prodLabel.slice(0, 32), colX.product, y);
      doc.setFont('helvetica', 'normal');
      doc.text(batchLabel.slice(0, 19), colX.batchExp, y);
      doc.text(getWriteOffActionLabel(e.actionType), colX.action, y);
      doc.text(getWriteOffReasonLabel(e.reason), colX.reason, y);
      doc.text(String(prevTotal), colX.prev, y, { align: 'right' });

      doc.setFont('helvetica', 'bold');
      doc.setTextColor(185, 28, 28);
      doc.text(
        e.freeQtyWrittenOff > 0
          ? `-${e.totalQtyWrittenOff} (${e.qtyWrittenOff}+${e.freeQtyWrittenOff}F)`
          : `-${e.totalQtyWrittenOff}`,
        colX.writtenOff,
        y,
        { align: 'right' }
      );
      doc.setTextColor(15, 23, 42);
      doc.setFont('helvetica', 'normal');
      doc.text(String(remTotal), colX.remaining, y, { align: 'right' });
      doc.text(Number(e.lossPurchaseValue || 0).toFixed(2), colX.lossPur, y, { align: 'right' });
      doc.setFont('helvetica', 'bold');
      doc.text(Number(e.lossPtrValue || 0).toFixed(2), colX.lossPtr, y, { align: 'right' });

      y += 5.1;

      if (hasNote) {
        doc.setFont('helvetica', 'italic');
        doc.setFontSize(6.8);
        doc.setTextColor(100, 116, 139);
        doc.text(`Note: ${e.notes.trim().slice(0, 110)}`, colX.product, y - 0.5);
        y += 3.6;
      }
    });

    // Grand Total Row
    ensureSpace(10, false);
    doc.setFillColor(226, 232, 240);
    doc.rect(margin, y - 3.6, usableW, 6.4, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.8);
    doc.setTextColor(11, 42, 99);
    doc.text('TOTAL WRITE-OFF', colX.product, y + 0.5);
    doc.setTextColor(185, 28, 28);
    doc.text(
      `-${totalUnits} (${totalPurQty}+${totalFreeQty}F)`,
      colX.writtenOff,
      y + 0.5,
      { align: 'right' }
    );
    doc.setTextColor(15, 23, 42);
    doc.text(totalLossPur.toFixed(2), colX.lossPur, y + 0.5, { align: 'right' });
    doc.setTextColor(11, 42, 99);
    doc.text(totalLossPtr.toFixed(2), colX.lossPtr, y + 0.5, { align: 'right' });
    y += 12;
  }

  // Declaration & Signatory Block
  ensureSpace(24, false);
  doc.setDrawColor(203, 213, 225);
  doc.setFillColor(248, 250, 252);
  doc.rect(margin, y, usableW, 20, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.setTextColor(15, 23, 42);
  doc.text('Inventory Reconciliation Declaration', margin + 4, y + 5.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.2);
  doc.setTextColor(71, 85, 105);
  doc.text(
    'All quantities listed above have been deducted from active Inventory, Batch Stock, Master Stock Book, and Closing Stock Statement as of the recorded dates.',
    margin + 4,
    y + 10.5
  );
  doc.text('Verified By: _______________________', margin + 4, y + 16.5);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.2);
  doc.setTextColor(11, 42, 99);
  doc.text(`FOR ${company.name}`, pageWidth - margin - 4, y + 6, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.6);
  doc.setTextColor(71, 85, 105);
  doc.text('Authorised Signatory', pageWidth - margin - 4, y + 16.5, { align: 'right' });

  addPageFooters(
    doc,
    company.name,
    'Expiry / Damaged Goods Write-Off Statement',
    margin
  );

  const dateTag = new Date().toISOString().slice(0, 10);
  doc.save(options?.fileName || `Karan_Expiry_Damaged_Statement_${dateTag}.pdf`);
}

/**
 * Generates an instant single-activity PDF voucher showing exact details of
 * what was deleted/adjusted in one write-off operation (single batch, partial qty, or full product).
 */
export function downloadSingleWriteOffVoucherPdf(
  entries: StockWriteOff[],
  company: CompanyProfile
): void {
  if (entries.length === 0) return;
  const first = entries[0];
  const slug = (first.refNo || 'WO').replace(/[^a-zA-Z0-9_-]+/g, '-');
  downloadWriteOffActivityPdf(entries, company, {
    fromDate: first.date,
    toDate: first.date,
    filterLabel: `Voucher: ${first.refNo} · ${getWriteOffActionLabel(first.actionType)} (${getWriteOffReasonLabel(first.reason)})`,
    title: 'EXPIRY / DAMAGED GOODS ACTIVITY VOUCHER',
    fileName: `Karan_WriteOff_Voucher_${slug}_${first.date}.pdf`,
  });
}
