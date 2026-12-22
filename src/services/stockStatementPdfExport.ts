import { jsPDF } from 'jspdf';
import { CompanyProfile } from '../types/erp';
import { formatDateDisplay } from '../utils/formatters';
import {
  DailyStatementRow,
  ProductStatementRow,
  StockSalesStatementReport,
} from './stockStatement';

function fmtRs(n: number): string {
  return `Rs. ${Number(n || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function fmtBilledPlusFree(billed: number, free: number, ret: number): string {
  const net = billed + free - ret;
  if (ret > 0) {
    return `${billed}+${free}F-${ret}R = ${net}`;
  }
  return `${billed} + ${free}F (${net})`;
}

function drawReportBanner(
  doc: jsPDF,
  company: CompanyProfile,
  title: string,
  subtitle: string,
  pageWidth: number,
  margin: number
): number {
  let y = 11;
  doc.setFillColor(11, 42, 99);
  doc.rect(margin, y, pageWidth - margin * 2, 22, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text(`${company.name} — ${title}`, margin + 4, y + 7.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.text(
    `GSTIN: ${company.gstin || '-'}  |  DL: ${company.dlNo1 || '-'}${company.dlNo2 ? ' / ' + company.dlNo2 : ''}  |  Ph: ${company.phone || '-'}`,
    margin + 4,
    y + 13.5
  );
  doc.text(subtitle, margin + 4, y + 18.8);

  return y + 26;
}

/**
 * Generates an A4 Portrait PDF of the Product-wise Stock, Sales & Closing Statement
 * for the selected From Date -> To Date range.
 */
export function downloadStockSalesStatementPdf(
  report: StockSalesStatementReport,
  company: CompanyProfile,
  options?: {
    rows?: ProductStatementRow[];
    filterLabel?: string;
    includeDailySummary?: boolean;
  }
): void {
  const rows = options?.rows ?? report.productRows;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = 210;
  const margin = 10;
  const usableW = pageWidth - margin * 2; // 190mm

  const periodStr = `Period: ${formatDateDisplay(report.fromDate)} to ${formatDateDisplay(report.toDate)} (${report.dayCount} days)${
    options?.filterLabel ? `  |  ${options.filterLabel}` : ''
  }`;

  let y = drawReportBanner(
    doc,
    company,
    'STOCK, SALES & CLOSING STATEMENT',
    `${periodStr}  |  Generated: ${new Date().toLocaleString()}`,
    pageWidth,
    margin
  );

  // Summary Metrics Strip
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.rect(margin, y, usableW, 13, 'FD');

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.2);
  const sumBilled = rows.reduce((s, r) => s + r.billedSaleQty, 0);
  const sumFree = rows.reduce((s, r) => s + r.freeSaleQty, 0);
  const sumRet = rows.reduce((s, r) => s + r.returnQty, 0);
  const sumNetSold = rows.reduce((s, r) => s + r.billedPlusFreeQty, 0);
  const sumSales = rows.reduce((s, r) => s + r.totalSalesAmount, 0);
  const sumOpening = rows.reduce((s, r) => s + r.openingStock, 0);
  const sumInward = rows.reduce((s, r) => s + r.inwardTotalQty, 0);
  const sumWriteOff = rows.reduce((s, r) => s + (r.writeOffQty || 0), 0);
  const sumClosing = rows.reduce((s, r) => s + r.closingStock, 0);
  const sumClosingVal = rows.reduce((s, r) => s + r.closingPtrValue, 0);

  doc.text(`Products: ${rows.length}`, margin + 3, y + 5);
  doc.text(`Opening Stock: ${sumOpening}`, margin + 32, y + 5);
  doc.text(`Inward: ${sumInward}`, margin + 68, y + 5);
  doc.text(`Write-Off: -${sumWriteOff}`, margin + 96, y + 5);
  doc.text(`Closing Stock: ${sumClosing} (${fmtRs(sumClosingVal)} PTR)`, margin + 125, y + 5);

  doc.setTextColor(11, 42, 99);
  doc.text(`Total Sales: ${fmtRs(sumSales)}`, margin + 3, y + 10.5);
  doc.setTextColor(23, 150, 66);
  doc.text(
    `Billed Sale + Free: ${sumBilled} Billed + ${sumFree} Free${sumRet > 0 ? ` - ${sumRet} Ret` : ''} = ${sumNetSold} Units`,
    margin + 68,
    y + 10.5
  );

  y += 17;

  // Table Column X positions within 190mm (margin=10..200)
  const colX = {
    sno: margin + 2,
    product: margin + 9,
    opening: margin + 78,
    inward: margin + 95,
    writeOff: margin + 114,
    salesAmt: margin + 139,
    billedFree: margin + 169,
    closing: pageWidth - margin - 2,
  };

  const drawTableHeader = () => {
    doc.setFillColor(241, 245, 249);
    doc.setDrawColor(148, 163, 184);
    doc.rect(margin, y - 4, usableW, 6.5, 'FD');
    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.4);
    doc.text('#', colX.sno, y);
    doc.text('Product Name', colX.product, y);
    doc.text('Opening', colX.opening, y, { align: 'right' });
    doc.text('Inward', colX.inward, y, { align: 'right' });
    doc.text('Write-Off', colX.writeOff, y, { align: 'right' });
    doc.text('Total Sales', colX.salesAmt, y, { align: 'right' });
    doc.text('Billed + Free', colX.billedFree, y, { align: 'right' });
    doc.text('Closing', colX.closing, y, { align: 'right' });
    y += 5.5;
  };

  const ensureSpace = (needed: number, redrawHeader = true) => {
    if (y + needed > 282) {
      doc.addPage();
      y = 14;
      if (redrawHeader) {
        drawTableHeader();
      }
    }
  };

  drawTableHeader();

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);

  if (rows.length === 0) {
    doc.setTextColor(100, 116, 139);
    doc.text('No product records found for the selected filter and date range.', margin + 4, y + 4);
    y += 10;
  } else {
    rows.forEach((r, idx) => {
      ensureSpace(7);
      if (idx % 2 === 1) {
        doc.setFillColor(248, 250, 252);
        doc.rect(margin, y - 3.6, usableW, 5.4, 'F');
      }
      doc.setTextColor(15, 23, 42);
      doc.text(String(idx + 1), colX.sno, y);
      const label = r.packing ? `${r.itemName} (${r.packing})` : r.itemName;
      doc.text(label.slice(0, 31), colX.product, y);
      doc.text(String(r.openingStock), colX.opening, y, { align: 'right' });
      doc.text(String(r.inwardTotalQty), colX.inward, y, { align: 'right' });
      if ((r.writeOffQty || 0) > 0) {
        doc.setTextColor(185, 28, 28);
        doc.text(`-${r.writeOffQty}`, colX.writeOff, y, { align: 'right' });
        doc.setTextColor(15, 23, 42);
      } else {
        doc.text('0', colX.writeOff, y, { align: 'right' });
      }
      doc.text(r.totalSalesAmount.toFixed(2), colX.salesAmt, y, { align: 'right' });
      doc.text(fmtBilledPlusFree(r.billedSaleQty, r.freeSaleQty, r.returnQty), colX.billedFree, y, {
        align: 'right',
      });
      doc.setFont('helvetica', 'bold');
      doc.text(String(r.closingStock), colX.closing, y, { align: 'right' });
      doc.setFont('helvetica', 'normal');
      y += 5.4;
    });

    // Grand Total Row
    ensureSpace(10, false);
    doc.setFillColor(226, 232, 240);
    doc.rect(margin, y - 3.6, usableW, 6.2, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.6);
    doc.setTextColor(11, 42, 99);
    doc.text('TOTAL', colX.product, y + 0.3);
    doc.text(String(sumOpening), colX.opening, y + 0.3, { align: 'right' });
    doc.text(String(sumInward), colX.inward, y + 0.3, { align: 'right' });
    doc.setTextColor(185, 28, 28);
    doc.text(sumWriteOff > 0 ? `-${sumWriteOff}` : '0', colX.writeOff, y + 0.3, { align: 'right' });
    doc.setTextColor(11, 42, 99);
    doc.text(sumSales.toFixed(2), colX.salesAmt, y + 0.3, { align: 'right' });
    doc.text(fmtBilledPlusFree(sumBilled, sumFree, sumRet), colX.billedFree, y + 0.3, {
      align: 'right',
    });
    doc.text(String(sumClosing), colX.closing, y + 0.3, { align: 'right' });
    y += 9;
  }

  // Optional Daily Summary Section on subsequent section/page
  if (options?.includeDailySummary && report.dailyRows.length > 0) {
    ensureSpace(22, false);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(11, 42, 99);
    doc.text('Daily Stock, Sales & Closing Summary', margin, y);
    y += 5;

    const drawDailyHeader = () => {
      doc.setFillColor(241, 245, 249);
      doc.rect(margin, y - 3.8, usableW, 6, 'F');
      doc.setTextColor(15, 23, 42);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.4);
      doc.text('Date', margin + 3, y);
      doc.text('Opening', margin + 48, y, { align: 'right' });
      doc.text('Inward (+)', margin + 72, y, { align: 'right' });
      doc.text('Write-Off', margin + 96, y, { align: 'right' });
      doc.text('Total Sales (Rs.)', margin + 128, y, { align: 'right' });
      doc.text('Billed + Free', margin + 162, y, { align: 'right' });
      doc.text('Closing', pageWidth - margin - 3, y, { align: 'right' });
      y += 5.2;
    };

    drawDailyHeader();
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);

    for (let i = 0; i < report.dailyRows.length; i++) {
      const d = report.dailyRows[i];
      if (y + 6 > 282) {
        doc.addPage();
        y = 14;
        drawDailyHeader();
      }
      if (i % 2 === 1) {
        doc.setFillColor(248, 250, 252);
        doc.rect(margin, y - 3.5, usableW, 5.2, 'F');
      }
      doc.setTextColor(15, 23, 42);
      doc.text(formatDateDisplay(d.date), margin + 3, y);
      doc.text(String(d.openingStock), margin + 48, y, { align: 'right' });
      doc.text(String(d.inwardTotalQty), margin + 72, y, { align: 'right' });
      if ((d.writeOffQty || 0) > 0) {
        doc.setTextColor(185, 28, 28);
        doc.text(`-${d.writeOffQty}`, margin + 96, y, { align: 'right' });
        doc.setTextColor(15, 23, 42);
      } else {
        doc.text('0', margin + 96, y, { align: 'right' });
      }
      doc.text(d.totalSalesAmount.toFixed(2), margin + 128, y, { align: 'right' });
      doc.text(fmtBilledPlusFree(d.billedSaleQty, d.freeSaleQty, d.returnQty), margin + 162, y, {
        align: 'right',
      });
      doc.setFont('helvetica', 'bold');
      doc.text(String(d.closingStock), pageWidth - margin - 3, y, { align: 'right' });
      doc.setFont('helvetica', 'normal');
      y += 5.2;
    }
  }

  doc.save(`Karan_Stock_Sales_Closing_${report.fromDate}_to_${report.toDate}.pdf`);
}

/**
 * Generates a dedicated Daily Stock, Sales & Closing PDF (day-by-day from From Date to To Date),
 * optionally including per-product movement lines on each active day.
 */
export function downloadDailyStockSalesPdf(
  report: StockSalesStatementReport,
  company: CompanyProfile,
  options?: {
    dailyRows?: DailyStatementRow[];
    productLabel?: string;
    includeProductLines?: boolean;
  }
): void {
  const dailyRows = options?.dailyRows ?? report.dailyRows;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = 210;
  const margin = 10;
  const usableW = pageWidth - margin * 2;

  const periodStr = `Period: ${formatDateDisplay(report.fromDate)} to ${formatDateDisplay(report.toDate)}${
    options?.productLabel ? `  |  Product: ${options.productLabel}` : '  |  All Products'
  }`;

  let y = drawReportBanner(
    doc,
    company,
    'DAILY STOCK, SALES & CLOSING REPORT',
    `${periodStr}  |  Generated: ${new Date().toLocaleString()}`,
    pageWidth,
    margin
  );

  const drawHeader = () => {
    doc.setFillColor(241, 245, 249);
    doc.setDrawColor(148, 163, 184);
    doc.rect(margin, y - 4, usableW, 6.5, 'FD');
    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.text('Date', margin + 3, y);
    doc.text('Opening', margin + 48, y, { align: 'right' });
    doc.text('Inward (+)', margin + 72, y, { align: 'right' });
    doc.text('Write-Off', margin + 96, y, { align: 'right' });
    doc.text('Total Sales (Rs.)', margin + 128, y, { align: 'right' });
    doc.text('Billed + Free', margin + 162, y, { align: 'right' });
    doc.text('Closing', pageWidth - margin - 3, y, { align: 'right' });
    y += 5.5;
  };

  const ensureSpace = (needed: number) => {
    if (y + needed > 282) {
      doc.addPage();
      y = 14;
      drawHeader();
    }
  };

  drawHeader();

  let totInward = 0;
  let totWriteOff = 0;
  let totBilled = 0;
  let totFree = 0;
  let totRet = 0;
  let totSales = 0;

  for (let i = 0; i < dailyRows.length; i++) {
    const d = dailyRows[i];
    totInward += d.inwardTotalQty;
    totWriteOff += d.writeOffQty || 0;
    totBilled += d.billedSaleQty;
    totFree += d.freeSaleQty;
    totRet += d.returnQty;
    totSales += d.totalSalesAmount;

    ensureSpace(6);
    if (i % 2 === 1) {
      doc.setFillColor(248, 250, 252);
      doc.rect(margin, y - 3.6, usableW, 5.4, 'F');
    }
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.6);
    doc.setTextColor(15, 23, 42);
    doc.text(formatDateDisplay(d.date), margin + 3, y);
    doc.text(String(d.openingStock), margin + 48, y, { align: 'right' });
    doc.text(String(d.inwardTotalQty), margin + 72, y, { align: 'right' });
    if ((d.writeOffQty || 0) > 0) {
      doc.setTextColor(185, 28, 28);
      doc.text(`-${d.writeOffQty}`, margin + 96, y, { align: 'right' });
      doc.setTextColor(15, 23, 42);
    } else {
      doc.text('0', margin + 96, y, { align: 'right' });
    }
    doc.text(d.totalSalesAmount.toFixed(2), margin + 128, y, { align: 'right' });
    doc.text(fmtBilledPlusFree(d.billedSaleQty, d.freeSaleQty, d.returnQty), margin + 162, y, {
      align: 'right',
    });
    doc.setFont('helvetica', 'bold');
    doc.text(String(d.closingStock), pageWidth - margin - 3, y, { align: 'right' });
    y += 5.4;

    if (options?.includeProductLines && d.products.length > 0) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.0);
      doc.setTextColor(71, 85, 105);
      for (const p of d.products) {
        ensureSpace(5);
        doc.text(`   • ${p.itemName.slice(0, 30)}`, margin + 6, y);
        doc.text(String(p.openingStock), margin + 48, y, { align: 'right' });
        doc.text(String(p.inwardTotalQty), margin + 72, y, { align: 'right' });
        doc.text((p.writeOffQty || 0) > 0 ? `-${p.writeOffQty}` : '0', margin + 96, y, {
          align: 'right',
        });
        doc.text(p.totalSalesAmount.toFixed(2), margin + 128, y, { align: 'right' });
        doc.text(fmtBilledPlusFree(p.billedSaleQty, p.freeSaleQty, p.returnQty), margin + 162, y, {
          align: 'right',
        });
        doc.text(String(p.closingStock), pageWidth - margin - 3, y, { align: 'right' });
        y += 4.5;
      }
      y += 1;
    }
  }

  // Summary Total Row
  ensureSpace(8);
  doc.setFillColor(226, 232, 240);
  doc.rect(margin, y - 3.6, usableW, 6.2, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.setTextColor(11, 42, 99);
  doc.text('PERIOD TOTAL', margin + 3, y + 0.3);
  doc.text(String(totInward), margin + 72, y + 0.3, { align: 'right' });
  doc.setTextColor(185, 28, 28);
  doc.text(totWriteOff > 0 ? `-${totWriteOff}` : '0', margin + 96, y + 0.3, { align: 'right' });
  doc.setTextColor(11, 42, 99);
  doc.text(totSales.toFixed(2), margin + 128, y + 0.3, { align: 'right' });
  doc.text(fmtBilledPlusFree(totBilled, totFree, totRet), margin + 162, y + 0.3, {
    align: 'right',
  });
  const endClosing = dailyRows.length > 0 ? dailyRows[dailyRows.length - 1].closingStock : 0;
  doc.text(String(endClosing), pageWidth - margin - 3, y + 0.3, { align: 'right' });

  doc.save(`Karan_Daily_Stock_Sales_${report.fromDate}_to_${report.toDate}.pdf`);
}
