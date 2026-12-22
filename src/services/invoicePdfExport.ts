import { jsPDF } from 'jspdf';
import { CompanyProfile, Item, Party, PurchaseBill, SaleInvoice } from '../types/erp';
import {
  amountToIndianWords,
  computeGstSlabSummary,
  formatDateDisplay,
  formatExpiryDisplay,
  getIndianStateLabel,
} from '../utils/formatters';
import {
  KARAN_DEFAULT_UPI_ID,
  KARAN_QR_PAYEE_NAME,
  loadKaranLogoDataUrl,
  resolveInvoiceQrDataUrl,
} from '../utils/invoiceAssets';

function fmt2(n: number): string {
  return Number(n || 0).toFixed(2);
}

function safeFileSlug(s: string): string {
  return (s || 'document').replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '');
}

function fitTextToWidth(doc: jsPDF, text: string, maxWidthMm: number): string {
  const s = String(text ?? '');
  if (!s || doc.getTextWidth(s) <= maxWidthMm) return s;
  let out = s;
  while (out.length > 1 && doc.getTextWidth(`${out}..`) > maxWidthMm) {
    out = out.slice(0, -1);
  }
  return out.length < s.length && out.length > 2 ? `${out}..` : out;
}

/**
 * Generates and downloads a standalone A4 Landscape (horizontal) GST Tax Invoice PDF
 * with a right-side tearable Acknowledgement & Payment Collection Slip.
 */
export async function downloadSaleInvoicePdf(
  invoice: SaleInvoice,
  company: CompanyProfile,
  customer?: Party,
  items: Item[] = []
): Promise<void> {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const margin = 7;
  const invWidth = 225; // Main GST invoice width (x=7 to x=232)
  const tearGap = 3; // Vertical perforation gap (x=232 to x=235)
  const slipX = margin + invWidth + tearGap; // x=235
  const slipWidth = 55; // Acknowledgement slip width (x=235 to x=290, leaving 7mm right margin)

  const stateLabel = getIndianStateLabel(invoice.partyStateCode || customer?.stateCode || '33');
  const isDoctorCustomer =
    customer?.customerCategory === 'doctor' || invoice.partyCustomerCategory === 'doctor';
  const doctorRegNo = customer?.doctorRegNo || invoice.partyDoctorRegNo || '';
  const titleLabel =
    invoice.billType === 'credit-note'
      ? 'CREDIT NOTE'
      : invoice.billType === 'retail-bill'
      ? 'RETAIL INVOICE'
      : 'GST INVOICE';

  const [logoDataUrl, qrDataUrl] = await Promise.all([
    loadKaranLogoDataUrl(),
    resolveInvoiceQrDataUrl(company, invoice.grandTotal, invoice.invoiceNo),
  ]);

  // Column x-boundaries (total 225mm from x=7 to x=232)
  const colWidths = [6, 12.5, 40.5, 11.5, 13, 7, 14, 9.5, 9, 7.5, 11.5, 11.5, 14, 14, 8, 12.5, 23];
  const colStarts: number[] = [];
  let cursor = margin;
  for (const w of colWidths) {
    colStarts.push(cursor);
    cursor += w;
  }
  const colRight = (i: number) => colStarts[i] + colWidths[i];

  const drawHeaderBox = (): number => {
    const y = 8;
    const h = 35;
    doc.setDrawColor(15, 23, 42);
    doc.setLineWidth(0.35);
    doc.rect(margin, y, invWidth, h);

    const leftW = 76;
    const midW = 77;
    const xMid = margin + leftW;
    const xRight = xMid + midW;

    doc.line(xMid, y, xMid, y + h);
    doc.line(xRight, y, xRight, y + h);

    // 1. Left Box: Premium Logo Letterhead & Company Profile
    doc.setTextColor(15, 23, 42);
    if (logoDataUrl) {
      const logoW = 40;
      const logoH = 14.8; // 2062:763 aspect ratio (~2.702)
      doc.addImage(logoDataUrl, 'PNG', margin + (leftW - logoW) / 2, y + 1.2, logoW, logoH);
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.2);
      doc.line(margin + 2, y + 16.8, margin + leftW - 2, y + 16.8);
      doc.setDrawColor(15, 23, 42);
      doc.setLineWidth(0.35);
    } else {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(12);
      doc.text(company.name.toUpperCase(), margin + leftW / 2, y + 8, { align: 'center' });
    }

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.7);
    const addrLines = doc.splitTextToSize(company.address, leftW - 4);
    doc.text(addrLines.slice(0, 2), margin + 2, y + 19.6);
    doc.text(fitTextToWidth(doc, `Email: ${company.email}`, leftW - 4), margin + 2, y + 25.8);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.5);
    doc.text(
      fitTextToWidth(doc, `D.L.NO : ${company.dlNo1}, ${company.dlNo2}`, leftW - 4),
      margin + 2,
      y + 29.4
    );
    doc.setFontSize(6.8);
    doc.text(`GSTIN : ${company.gstin}`, margin + 2, y + 33.0);
    doc.text(`Phone : ${company.phone}`, margin + leftW - 2, y + 33.0, { align: 'right' });

    // 2. Center Box: Invoice Meta Grid (4 rows of 8.75mm; rows 3-4 merged for Invoice No & Date)
    const xMidSplit = xMid + midW / 2;
    const xLabelSplit = xMid + 24;
    doc.line(xMidSplit, y, xMidSplit, y + 17.5);
    doc.line(xMid, y + 8.75, xRight, y + 8.75);
    doc.line(xMid, y + 17.5, xRight, y + 17.5);
    doc.line(xMid, y + 26.25, xRight, y + 26.25);
    doc.line(xLabelSplit, y + 17.5, xLabelSplit, y + h);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.8);
    doc.text(titleLabel, xMid + midW / 4, y + 5.8, { align: 'center' });

    doc.setFontSize(7.1);
    doc.text(
      fitTextToWidth(doc, `State: ${stateLabel}`, midW / 2 - 2),
      xMidSplit + midW / 4,
      y + 5.6,
      { align: 'center' }
    );

    doc.setFontSize(10.2);
    doc.text(invoice.paymentMode.toUpperCase(), xMid + midW / 4, y + 14.5, { align: 'center' });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.text(
      fitTextToWidth(doc, `L.R.No. ${invoice.lrNo || '-'}`, midW / 2 - 2),
      xMidSplit + midW / 4,
      y + 12.1,
      { align: 'center' }
    );
    doc.text(
      `DATE: ${invoice.lrDate ? formatDateDisplay(invoice.lrDate) : formatDateDisplay(invoice.date)}`,
      xMidSplit + midW / 4,
      y + 15.8,
      { align: 'center' }
    );

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.text('Invoice No', xMid + 2, y + 23.2);
    doc.setFontSize(10.2);
    doc.text(
      fitTextToWidth(doc, invoice.invoiceNo, xRight - xLabelSplit - 3),
      xLabelSplit + (xRight - xLabelSplit) / 2,
      y + 23.3,
      { align: 'center' }
    );

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.text('Invoice Date', xMid + 2, y + 31.9);
    doc.setFontSize(10.2);
    doc.text(
      formatDateDisplay(invoice.date),
      xLabelSplit + (xRight - xLabelSplit) / 2,
      y + 32.0,
      { align: 'center' }
    );

    // 3. Right Box: Buyer Party Details
    const rightW = invWidth - leftW - midW;
    if (isDoctorCustomer) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.1);
      doc.text('Party Name:', xRight + 2, y + 4.4);
      doc.setFontSize(9.2);
      doc.text(
        fitTextToWidth(doc, invoice.partyName.toUpperCase(), rightW - 4),
        xRight + 2,
        y + 8.8
      );

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.7);
      const partyAddrLines = doc.splitTextToSize(
        invoice.partyAddress || customer?.address || 'Local Counter Sale',
        rightW - 4
      );
      doc.text(partyAddrLines.slice(0, 2), xRight + 2, y + 12.8);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.0);
      doc.text(
        `PHONE. : ${customer?.phone || invoice.partyPhone || '-'}`,
        xRight + 2,
        y + 20.6
      );
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.9);
      doc.text(
        fitTextToWidth(doc, `DOCTOR REG. NO. : ${doctorRegNo || '-'}`, rightW - 4),
        xRight + 2,
        y + 24.4
      );
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.8);
      doc.text(
        fitTextToWidth(doc, `D.L.NO: ${invoice.partyDlNo || '-'}`, rightW - 4),
        xRight + 2,
        y + 28.2
      );
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.9);
      doc.text(
        fitTextToWidth(doc, `GSTIN : ${invoice.partyGstin || 'Unregistered'}`, rightW - 4),
        xRight + 2,
        y + 32.0
      );
    } else {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.3);
      doc.text('Party Name:', xRight + 2, y + 5);
      doc.setFontSize(9.4);
      doc.text(
        fitTextToWidth(doc, invoice.partyName.toUpperCase(), rightW - 4),
        xRight + 2,
        y + 10
      );

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.9);
      const partyAddrLines = doc.splitTextToSize(
        invoice.partyAddress || customer?.address || 'Local Counter Sale',
        rightW - 4
      );
      doc.text(partyAddrLines.slice(0, 2), xRight + 2, y + 14.6);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.2);
      doc.text(
        `PHONE. : ${customer?.phone || invoice.partyPhone || '-'}`,
        xRight + 2,
        y + 23.4
      );
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.9);
      doc.text(
        fitTextToWidth(doc, `D.L.NO: ${invoice.partyDlNo || '-'}`, rightW - 4),
        xRight + 2,
        y + 27.5
      );
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.9);
      doc.text(
        fitTextToWidth(
          doc,
          `GSTIN : ${invoice.partyGstin || 'Unregistered'}`,
          rightW - 4
        ),
        xRight + 2,
        y + 31.8
      );
    }

    return y + h;
  };

  const drawTableHeader = (startY: number): number => {
    const h = 9;
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(15, 23, 42);
    doc.setLineWidth(0.3);
    doc.rect(margin, startY, invWidth, h, 'FD');

    for (let i = 1; i < colStarts.length; i++) {
      if (i === 15) {
        doc.line(colStarts[i], startY + 4.4, colStarts[i], startY + h);
      } else {
        doc.line(colStarts[i], startY, colStarts[i], startY + h);
      }
    }
    doc.line(colStarts[14], startY + 4.4, colStarts[16], startY + 4.4);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.1);
    doc.setTextColor(15, 23, 42);

    doc.text('Sno', colStarts[0] + colWidths[0] / 2, startY + 5.6, { align: 'center' });
    doc.text('HSN', colStarts[1] + 1, startY + 5.6);
    doc.setFontSize(7.9);
    doc.text('Product Name', colStarts[2] + 1.2, startY + 5.7);
    doc.setFontSize(7.1);
    doc.text('PACK', colStarts[3] + 1, startY + 5.6);
    doc.text('MFG', colStarts[4] + 1, startY + 5.6);
    doc.text('DIV.', colStarts[5] + colWidths[5] / 2, startY + 5.6, { align: 'center' });
    doc.text('Batch', colStarts[6] + 1, startY + 5.6);
    doc.text('Exp', colStarts[7] + colWidths[7] / 2, startY + 5.6, { align: 'center' });
    doc.text('Qty.', colRight(8) - 0.9, startY + 5.6, { align: 'right' });
    doc.text('Free', colRight(9) - 0.9, startY + 5.6, { align: 'right' });
    doc.text('M.R.P.', colRight(10) - 0.9, startY + 5.6, { align: 'right' });
    doc.text('RATE', colRight(11) - 0.9, startY + 5.6, { align: 'right' });
    doc.text('AMOUNT', colRight(12) - 0.9, startY + 5.6, { align: 'right' });
    doc.setFontSize(6.6);
    doc.text('TAXABLE', colRight(13) - 0.9, startY + 3.8, { align: 'right' });
    doc.setFontSize(6.2);
    doc.text('Value', colRight(13) - 0.9, startY + 7.5, { align: 'right' });
    doc.setFontSize(7.1);
    doc.text('GST', (colStarts[14] + colStarts[16]) / 2, startY + 3.3, { align: 'center' });
    doc.setFontSize(6.4);
    doc.text('%', colStarts[14] + colWidths[14] / 2, startY + 7.6, { align: 'center' });
    doc.text('TAX AMT', colRight(15) - 0.8, startY + 7.6, { align: 'right' });
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    doc.text('AMOUNT', colRight(16) - 1, startY + 5.7, { align: 'right' });

    return startY + h;
  };

  let y = drawHeaderBox();
  y = drawTableHeader(y);
  const tableBodyStartY = y;

  const rowH = 6.0;
  const maxBodyBottomOnSinglePage = 128;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);

  invoice.lines.forEach((l, idx) => {
    if (y + rowH > 192) {
      doc.line(margin, y, margin + invWidth, y);
      doc.addPage();
      y = drawHeaderBox();
      y = drawTableHeader(y);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7);
    }

    const matchedItem = items.find((i) => i.id === l.itemId);
    const mfgLabel = (l.mfg || matchedItem?.company || '-').toUpperCase().slice(0, 10);
    const divLabel = (l.division || matchedItem?.rackLocation || 'KLC').toUpperCase().slice(0, 4);
    const batchLabel = (l.batchNo || '-').slice(0, 10);
    const grossAmount = +(l.qty * l.rate).toFixed(2);
    const lineTax = +(l.cgstAmount + l.sgstAmount + l.igstAmount).toFixed(2);

    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.2);
    doc.line(margin, y + rowH, margin + invWidth, y + rowH);
    doc.setDrawColor(15, 23, 42);
    doc.setLineWidth(0.25);
    doc.line(margin, y, margin, y + rowH);
    doc.line(margin + invWidth, y, margin + invWidth, y + rowH);
    for (let i = 1; i < colStarts.length; i++) {
      doc.line(colStarts[i], y, colStarts[i], y + rowH);
    }

    const ty = y + 4.3;
    doc.setTextColor(15, 23, 42);
    doc.setFontSize(7);
    doc.text(String(idx + 1), colStarts[0] + colWidths[0] / 2, ty, { align: 'center' });
    doc.text(fitTextToWidth(doc, l.hsn, colWidths[1] - 1.4), colStarts[1] + 0.7, ty);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.1);
    doc.text(
      fitTextToWidth(doc, l.itemName.toUpperCase(), colWidths[2] - 1.8),
      colStarts[2] + 0.9,
      ty
    );
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.text(
      fitTextToWidth(doc, l.packing.toUpperCase(), colWidths[3] - 1.4),
      colStarts[3] + 0.7,
      ty
    );
    doc.text(fitTextToWidth(doc, mfgLabel, colWidths[4] - 1.4), colStarts[4] + 0.7, ty);
    doc.setFontSize(6.6);
    doc.text(divLabel, colStarts[5] + colWidths[5] / 2, ty, { align: 'center' });
    doc.setFontSize(7);
    doc.text(fitTextToWidth(doc, batchLabel, colWidths[6] - 1.4), colStarts[6] + 0.7, ty);
    doc.text(formatExpiryDisplay(l.expiry), colStarts[7] + colWidths[7] / 2, ty, { align: 'center' });
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.9);
    doc.text(String(l.qty), colRight(8) - 0.8, ty, { align: 'right' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.text(String(l.freeQty), colRight(9) - 0.8, ty, { align: 'right' });
    doc.text(fmt2(l.mrp), colRight(10) - 0.8, ty, { align: 'right' });
    doc.setFontSize(7.4);
    doc.text(fmt2(l.rate), colRight(11) - 0.8, ty, { align: 'right' });
    doc.text(fmt2(grossAmount), colRight(12) - 0.8, ty, { align: 'right' });
    doc.setFont('helvetica', 'bold');
    doc.text(fmt2(l.taxableAmount), colRight(13) - 0.8, ty, { align: 'right' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.text(l.gstRate.toFixed(1), colStarts[14] + colWidths[14] / 2, ty, { align: 'center' });
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.4);
    doc.text(fmt2(lineTax), colRight(15) - 0.8, ty, { align: 'right' });
    doc.setFontSize(8.8);
    doc.text(fmt2(l.totalAmount), colRight(16) - 1, ty, { align: 'right' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);

    y += rowH;
  });

  // Pad vertical lines down to standard footer start on page 1 if few rows
  if (y < maxBodyBottomOnSinglePage && y >= tableBodyStartY) {
    doc.setDrawColor(15, 23, 42);
    doc.setLineWidth(0.25);
    doc.line(margin, y, margin, maxBodyBottomOnSinglePage);
    doc.line(margin + invWidth, y, margin + invWidth, maxBodyBottomOnSinglePage);
    for (let i = 1; i < colStarts.length; i++) {
      doc.line(colStarts[i], y, colStarts[i], maxBodyBottomOnSinglePage);
    }
    y = maxBodyBottomOnSinglePage;
  }

  // Ensure bottom summary + footer fits cleanly (~75mm needed)
  if (y > 129) {
    doc.line(margin, y, margin + invWidth, y);
    doc.addPage();
    y = 12;
  }

  // BOTTOM SUMMARY BOX (GST Slab Summary + Item Stats + Totals)
  const slabRows = computeGstSlabSummary(invoice);
  const slabCgstSum = +slabRows.reduce((s, r) => s + r.cgstAmt, 0).toFixed(2);
  const slabSgstSum = +slabRows.reduce((s, r) => s + r.sgstAmt, 0).toFixed(2);
  const slabIgstSum = +slabRows.reduce((s, r) => s + r.igstAmt, 0).toFixed(2);
  const effectiveCgstTotal = invoice.cgstTotal > 0 ? invoice.cgstTotal : slabCgstSum;
  const effectiveSgstTotal = invoice.sgstTotal > 0 ? invoice.sgstTotal : slabSgstSum;
  const effectiveIgstTotal = invoice.igstTotal > 0 ? invoice.igstTotal : slabIgstSum;
  const totalGstSum = +(effectiveCgstTotal + effectiveSgstTotal + effectiveIgstTotal).toFixed(2);

  const slabRowH = 5.2;
  const summaryH = Math.max(37, 5.6 + slabRows.length * slabRowH + 5.6);
  const slabW = 124;
  const statsW = 43;
  const totalsW = invWidth - slabW - statsW; // 58mm
  const xStats = margin + slabW;
  const xTotals = xStats + statsW;

  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.35);
  doc.rect(margin, y, invWidth, summaryH);
  doc.line(xStats, y, xStats, y + summaryH);
  doc.line(xTotals, y, xTotals, y + summaryH);

  // Left: GST Slab Table
  const sCols = [23, 19, 14, 17, 14, 17, 20]; // sum = 124
  const sX: number[] = [];
  let sxCursor = margin;
  for (const w of sCols) {
    sX.push(sxCursor);
    sxCursor += w;
  }
  const sRight = (i: number) => sX[i] + sCols[i];

  doc.setFillColor(248, 250, 252);
  doc.rect(margin, y, slabW, 5.6, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.4);
  doc.text('CLASS', sX[0] + sCols[0] / 2, y + 3.9, { align: 'center' });
  doc.text('TOTAL', sRight(1) - 1.2, y + 3.9, { align: 'right' });
  doc.text('CGST %', sRight(2) - 1.2, y + 3.9, { align: 'right' });
  doc.text('CGST', sRight(3) - 1.2, y + 3.9, { align: 'right' });
  doc.text('SGST %', sRight(4) - 1.2, y + 3.9, { align: 'right' });
  doc.text('SGST', sRight(5) - 1.2, y + 3.9, { align: 'right' });
  doc.text('TOTAL GST', sRight(6) - 1.2, y + 3.9, { align: 'right' });

  let sy = y + 5.6;
  doc.setFontSize(7.4);
  slabRows.forEach((r) => {
    doc.setDrawColor(203, 213, 225);
    doc.line(margin, sy + slabRowH, xStats, sy + slabRowH);
    doc.setDrawColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    doc.text(r.label, sX[0] + 1.2, sy + 3.7);
    doc.setFont('helvetica', 'normal');
    doc.text(fmt2(r.taxable), sRight(1) - 1.2, sy + 3.7, { align: 'right' });
    doc.text(`${r.cgstPct.toFixed(1)}%`, sRight(2) - 1.2, sy + 3.7, { align: 'right' });
    doc.text(fmt2(r.cgstAmt), sRight(3) - 1.2, sy + 3.7, { align: 'right' });
    doc.text(`${r.sgstPct.toFixed(1)}%`, sRight(4) - 1.2, sy + 3.7, { align: 'right' });
    doc.text(fmt2(r.sgstAmt), sRight(5) - 1.2, sy + 3.7, { align: 'right' });
    doc.text(fmt2(r.totalGstAmt), sRight(6) - 1.2, sy + 3.7, { align: 'right' });
    sy += slabRowH;
  });

  // Slab TOTAL row
  const slabTotY = y + summaryH - 5.6;
  doc.line(margin, slabTotY, xStats, slabTotY);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.7);
  doc.text('TOTAL', sX[0] + sCols[0] / 2, slabTotY + 3.9, { align: 'center' });
  doc.text(fmt2(invoice.taxableTotal), sRight(1) - 1.2, slabTotY + 3.9, { align: 'right' });
  doc.text(fmt2(effectiveCgstTotal), sRight(3) - 1.2, slabTotY + 3.9, { align: 'right' });
  doc.text(fmt2(effectiveSgstTotal), sRight(5) - 1.2, slabTotY + 3.9, { align: 'right' });
  doc.text(fmt2(totalGstSum), sRight(6) - 1.2, slabTotY + 3.9, { align: 'right' });

  for (let i = 1; i < sX.length; i++) {
    doc.line(sX[i], y, sX[i], y + summaryH);
  }

  // Middle: Item / Qty / Disc% Stats
  const totalQty = invoice.lines.reduce((s, l) => s + l.qty, 0);
  const totalFree = invoice.lines.reduce((s, l) => s + l.freeQty, 0);
  const avgDiscPct =
    invoice.subTotal > 0 ? +((invoice.totalDiscount / invoice.subTotal) * 100).toFixed(2) : 0;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.text(`Total Item : ${invoice.lines.length}`, xStats + statsW / 2, y + 7.5, {
    align: 'center',
  });
  doc.text(
    `Total Qty : ${totalQty}${totalFree > 0 ? `+${totalFree}F` : ''}`,
    xStats + statsW / 2,
    y + 13.5,
    { align: 'center' }
  );
  doc.text(`Disc % : ${avgDiscPct}%`, xStats + statsW / 2, y + 19.5, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  doc.text(
    `Round Off : ${invoice.roundOff >= 0 ? '+' : ''}${invoice.roundOff.toFixed(2)}`,
    xStats + statsW / 2,
    y + 25.5,
    { align: 'center' }
  );

  // Right: Totals & Grand Total
  const tRight = margin + invWidth - 1.8;
  doc.setFillColor(248, 250, 252);
  doc.rect(xTotals, y, totalsW, 5.2, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.9);
  doc.text('TOTAL:', xTotals + 1.8, y + 3.8);
  doc.text(fmt2(invoice.subTotal), tRight, y + 3.8, { align: 'right' });

  const totalTax = totalGstSum;
  const payableBeforeRound = +(invoice.taxableTotal + totalTax).toFixed(2);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.2);
  doc.text('DIS AMT.:', xTotals + 1.8, y + 8.9);
  doc.text(fmt2(invoice.totalDiscount), tRight, y + 8.9, { align: 'right' });

  doc.setFont('helvetica', 'bold');
  doc.text('CGST PAYABLE:', xTotals + 1.8, y + 12.7);
  doc.text(fmt2(effectiveCgstTotal), tRight, y + 12.7, { align: 'right' });

  doc.text('SGST PAYABLE:', xTotals + 1.8, y + 16.5);
  doc.text(fmt2(effectiveSgstTotal), tRight, y + 16.5, { align: 'right' });

  doc.text('IGST PAYABLE:', xTotals + 1.8, y + 20.3);
  doc.text(fmt2(effectiveIgstTotal), tRight, y + 20.3, { align: 'right' });

  doc.text('PAYABLE:', xTotals + 1.8, y + 24.1);
  doc.text(fmt2(payableBeforeRound), tRight, y + 24.1, { align: 'right' });

  const grandRowY = y + summaryH - 6.5;
  doc.line(xTotals, grandRowY, margin + invWidth, grandRowY);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.1);
  doc.setTextColor(11, 42, 99);
  doc.text('GRAND TOTAL', xTotals + 1.8, grandRowY + 4.7);
  doc.text(`Rs. ${fmt2(invoice.grandTotal)}`, tRight, grandRowY + 4.7, { align: 'right' });

  y += summaryH;

  // IN WORDS STRIP
  doc.setTextColor(15, 23, 42);
  doc.rect(margin, y, invWidth, 5.8);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.1);
  doc.text(
    fitTextToWidth(doc, `In Words: ${amountToIndianWords(invoice.grandTotal)}`, invWidth - 4),
    margin + 2,
    y + 4.1
  );
  y += 5.8;

  // BANK STRIP
  doc.setFillColor(248, 250, 252);
  doc.rect(margin, y, invWidth, 5.4, 'FD');
  doc.setFontSize(7);
  doc.text(
    fitTextToWidth(
      doc,
      `${company.bankName.toUpperCase()}   A/C NO: ${company.accountNo}   IFSC CODE: ${company.ifsc}   UPI: ${company.upiId || KARAN_DEFAULT_UPI_ID}`,
      invWidth - 4
    ),
    margin + 2,
    y + 3.7
  );
  y += 5.4;

  // FOOTER: TERMS + WARRANTY | BANK QR | SIGNATORY
  const footerH = 26;
  const termsW = 112;
  const qrW = 56;
  const xQr = margin + termsW;
  const xSig = xQr + qrW;

  doc.rect(margin, y, invWidth, footerH);
  doc.line(xQr, y, xQr, y + footerH);
  doc.line(xSig, y, xSig, y + footerH);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.9);
  doc.text('Terms & Conditions :', margin + 2, y + 4);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6);
  const termsText = `${company.terms}\nOn the basis of the warranty given to us by the suppliers, We do hereby give the warranty that the goods supplied herein do not contravene in any way the provisions of Section 18 of Drugs Act, 1940.`;
  const wrappedTerms = doc.splitTextToSize(termsText, termsW - 4);
  doc.text(wrappedTerms.slice(0, 6), margin + 2, y + 7.3);

  // Bank QR
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.6);
  doc.text('Bank QR:', xQr + 2, y + 5.2);
  if (!company.bankQrDataUrl) {
    doc.setFontSize(6.7);
    doc.text(KARAN_QR_PAYEE_NAME, xQr + 2, y + 9.8);
  }
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.2);
  const upiLines = doc.splitTextToSize(company.upiId || KARAN_DEFAULT_UPI_ID, 29);
  doc.text(upiLines.slice(0, 2), xQr + 2, y + 13.8);
  doc.setFontSize(5.8);
  doc.text('Scan to pay via UPI', xQr + 2, y + 21.5);
  try {
    if (qrDataUrl) {
      doc.addImage(qrDataUrl, 'PNG', xQr + 32.5, y + 2, 21.5, 21.5);
    }
  } catch {
    // Skip if QR unavailable
  }

  // Signatory
  const sigCenterX = xSig + (invWidth - termsW - qrW) / 2;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.8);
  doc.text(`FOR ${company.name.toUpperCase()}`, sigCenterX, y + 6.5, {
    align: 'center',
  });
  doc.setFontSize(9.4);
  doc.text('Authorised Signatory', sigCenterX, y + 22.5, {
    align: 'center',
  });

  const finalBottomY = y + footerH;

  // =========================================================================
  // VERTICAL TEARABLE PERFORATION LINE + RIGHT-SIDE ACKNOWLEDGEMENT SLIP
  // =========================================================================
  const slipTopY = 8;
  const slipBottomY = Math.max(finalBottomY, 196);
  const tearX = margin + invWidth + tearGap / 2;

  doc.setDrawColor(100, 116, 139);
  doc.setLineWidth(0.35);
  doc.setLineDashPattern([1.6, 1.4], 0);
  doc.line(tearX, slipTopY, tearX, slipBottomY);
  doc.setLineDashPattern([], 0);

  // Outer frame for Acknowledgement Slip
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.35);
  doc.rect(slipX, slipTopY, slipWidth, slipBottomY - slipTopY);

  let syCursor = slipTopY;

  // 1. Company Header inside Slip
  if (logoDataUrl) {
    const sLogoW = 28;
    const sLogoH = 10.36;
    doc.addImage(logoDataUrl, 'PNG', slipX + (slipWidth - sLogoW) / 2, syCursor + 1.4, sLogoW, sLogoH);
  } else {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(15, 23, 42);
    doc.text(company.name.toUpperCase(), slipX + slipWidth / 2, syCursor + 7, { align: 'center' });
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6);
  doc.setTextColor(71, 85, 105);
  doc.text(`Ph: ${company.phone}  GST: ${company.gstin}`, slipX + slipWidth / 2, syCursor + 14.5, {
    align: 'center',
  });
  syCursor += 16.5;

  // 2. Acknowledgement Slip Banner
  doc.setFillColor(248, 250, 252);
  doc.rect(slipX, syCursor, slipWidth, 9.5, 'FD');
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text('ACKNOWLEDGEMENT SLIP', slipX + slipWidth / 2, syCursor + 4.4, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.1);
  doc.text(`${titleLabel} · Payment Collection Copy`, slipX + slipWidth / 2, syCursor + 7.9, {
    align: 'center',
  });
  syCursor += 9.5;

  // 3. Invoice & Party Details
  const sLeft = slipX + 2;
  const sRightEdge = slipX + slipWidth - 2;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.9);
  doc.text('Invoice No:', sLeft, syCursor + 4.2);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.text(invoice.invoiceNo, sRightEdge, syCursor + 4.2, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.9);
  doc.text('Date:', sLeft, syCursor + 8.4);
  doc.setFont('helvetica', 'bold');
  doc.text(formatDateDisplay(invoice.date), sRightEdge, syCursor + 8.4, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.text('Mode / Qty:', sLeft, syCursor + 12.6);
  doc.setFont('helvetica', 'bold');
  doc.text(
    `${invoice.paymentMode} · ${invoice.lines.length} (${totalQty}${totalFree > 0 ? `+${totalFree}F` : ''})`,
    sRightEdge,
    syCursor + 12.6,
    { align: 'right' }
  );

  doc.setDrawColor(226, 232, 240);
  doc.line(slipX + 1.5, syCursor + 14.5, slipX + slipWidth - 1.5, syCursor + 14.5);
  doc.setDrawColor(15, 23, 42);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.4);
  doc.setTextColor(71, 85, 105);
  doc.text('Party Name:', sLeft, syCursor + 18);
  doc.setTextColor(15, 23, 42);
  doc.setFontSize(7.6);
  const slipPartyLines = doc.splitTextToSize(invoice.partyName.toUpperCase(), slipWidth - 4);
  doc.text(slipPartyLines.slice(0, 2), sLeft, syCursor + 21.8);
  const partyOffset = slipPartyLines.length > 1 ? 3.5 : 0;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.7);
  doc.text(`Ph: ${customer?.phone || invoice.partyPhone || '-'}`, sLeft, syCursor + 26 + partyOffset);
  let slipExtraOffset = 0;
  if (isDoctorCustomer) {
    doc.text(
      fitTextToWidth(doc, `Reg. No.: ${doctorRegNo || '-'}`, slipWidth - 4),
      sLeft,
      syCursor + 29.6 + partyOffset
    );
    slipExtraOffset = 3.6;
  }
  doc.text(
    fitTextToWidth(doc, `GSTIN: ${invoice.partyGstin || 'Unregistered'}`, slipWidth - 4),
    sLeft,
    syCursor + 29.8 + partyOffset + slipExtraOffset
  );
  syCursor += 32 + partyOffset + slipExtraOffset;

  // 4. Payables Summary Block
  doc.setFillColor(248, 250, 252);
  doc.rect(slipX, syCursor, slipWidth, 5.4, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.2);
  doc.text('PAYABLES SUMMARY', slipX + slipWidth / 2, syCursor + 3.8, { align: 'center' });
  syCursor += 5.4;

  const slipPayRows: Array<[string, string, boolean?]> = [
    ['Sub Total:', fmt2(invoice.subTotal)],
    ['Discount (-):', fmt2(invoice.totalDiscount)],
    ['Taxable Val:', fmt2(invoice.taxableTotal), true],
    ['CGST:', fmt2(effectiveCgstTotal)],
    ['SGST:', fmt2(effectiveSgstTotal)],
    ['IGST:', fmt2(effectiveIgstTotal)],
    ['Round Off:', `${invoice.roundOff >= 0 ? '+' : ''}${invoice.roundOff.toFixed(2)}`],
  ];

  doc.setFontSize(7);
  slipPayRows.forEach(([label, val, bold]) => {
    syCursor += 4.3;
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.text(label, sLeft, syCursor);
    doc.text(val, sRightEdge, syCursor, { align: 'right' });
  });
  syCursor += 2;

  // Grand Total Highlighted Row inside Slip
  doc.setFillColor(248, 250, 252);
  doc.rect(slipX, syCursor, slipWidth, 6.8, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.4);
  doc.setTextColor(11, 42, 99);
  doc.text('GRAND TOTAL', sLeft, syCursor + 4.7);
  doc.text(`Rs. ${fmt2(invoice.grandTotal)}`, sRightEdge, syCursor + 4.7, { align: 'right' });
  syCursor += 6.8;

  const balanceDue = Math.max(0, +(invoice.grandTotal - (invoice.paidAmount || 0)).toFixed(2));
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  doc.text('Paid Today:', sLeft, syCursor + 4.3);
  doc.text(fmt2(invoice.paidAmount), sRightEdge, syCursor + 4.3, { align: 'right' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.text('BALANCE DUE:', sLeft, syCursor + 8.8);
  doc.text(`Rs. ${fmt2(balanceDue)}`, sRightEdge, syCursor + 8.8, { align: 'right' });
  syCursor += 11;

  doc.line(slipX, syCursor, slipX + slipWidth, syCursor);

  // 5. Payment Collection Details Write-in Fields
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.9);
  doc.text('PAYMENT COLLECTION DETAILS', sLeft, syCursor + 4.4);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.8);
  doc.text('Recd. Amt: __________________', sLeft, syCursor + 10.2);
  doc.text('Date:       __________________', sLeft, syCursor + 15.8);
  doc.text('Mode:  [ ] Cash  [ ] UPI  [ ] Chq', sLeft, syCursor + 21.2);
  doc.text('Ref / Chq: __________________', sLeft, syCursor + 26.8);

  // 6. Receiver & Karan Life Care Sign-off anchored to slip bottom
  const signLineY = slipBottomY - 12;
  doc.setDrawColor(203, 213, 225);
  doc.line(slipX + 1.5, signLineY, slipX + slipWidth - 1.5, signLineY);
  doc.setDrawColor(15, 23, 42);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6);
  doc.setTextColor(71, 85, 105);
  doc.text('Goods & bill received in good condition.', sLeft, signLineY + 3.4);

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.4);
  doc.text("Receiver's Sign", slipX + slipWidth / 2, slipBottomY - 2.4, { align: 'center' });

  doc.save(`Karan_Invoice_${safeFileSlug(invoice.invoiceNo)}_${invoice.date}.pdf`);
}

/**
 * Generates and downloads an A4 Purchase Bill summary PDF copy.
 */
export function downloadPurchaseBillPdf(bill: PurchaseBill, company: CompanyProfile): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = 210;
  const margin = 10;
  const contentWidth = pageWidth - margin * 2;
  let y = 12;

  doc.setFillColor(11, 42, 99);
  doc.rect(margin, y, contentWidth, 18, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text(`${company.name} — PURCHASE / STOCK INWARD VOUCHER`, margin + 4, y + 7.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.text(
    `GSTIN: ${company.gstin}  |  Entry No: ${bill.entryNo}  |  Date: ${formatDateDisplay(bill.date)}`,
    margin + 4,
    y + 13.5
  );
  y += 22;

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text(`Supplier: ${bill.partyName}`, margin, y);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.text(
    `Supplier Bill No: ${bill.supplierBillNo}  |  GSTIN: ${bill.partyGstin || '-'}  |  Mode: ${bill.paymentMode}`,
    margin,
    y + 5
  );
  y += 10;

  doc.setFillColor(241, 245, 249);
  doc.rect(margin, y, contentWidth, 6.5, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.2);
  doc.text('#', margin + 2, y + 4.3);
  doc.text('Product & Pack', margin + 7, y + 4.3);
  doc.text('HSN', margin + 62, y + 4.3);
  doc.text('Batch', margin + 79, y + 4.3);
  doc.text('Exp', margin + 97, y + 4.3);
  doc.text('Qty+Free', margin + 120, y + 4.3, { align: 'right' });
  doc.text('Pur.Rate', margin + 140, y + 4.3, { align: 'right' });
  doc.text('PTR', margin + 156, y + 4.3, { align: 'right' });
  doc.text('GST%', margin + 170, y + 4.3, { align: 'right' });
  doc.text('Amount', pageWidth - margin - 2, y + 4.3, { align: 'right' });
  y += 6.5;

  doc.setFont('helvetica', 'normal');
  bill.lines.forEach((l, idx) => {
    if (y > 265) {
      doc.addPage();
      y = 14;
    }
    doc.text(String(idx + 1), margin + 2, y + 4.2);
    doc.text(`${l.itemName} (${l.packing})`.slice(0, 32), margin + 7, y + 4.2);
    doc.text(l.hsn.slice(0, 8), margin + 62, y + 4.2);
    doc.text(l.batchNo.slice(0, 10), margin + 79, y + 4.2);
    doc.text(formatExpiryDisplay(l.expiry), margin + 97, y + 4.2);
    doc.text(`${l.qty}+${l.freeQty}`, margin + 120, y + 4.2, { align: 'right' });
    doc.text(fmt2(l.purchaseRate), margin + 140, y + 4.2, { align: 'right' });
    doc.text(fmt2(l.ptr), margin + 156, y + 4.2, { align: 'right' });
    doc.text(`${l.gstRate}%`, margin + 170, y + 4.2, { align: 'right' });
    doc.text(fmt2(l.totalAmount), pageWidth - margin - 2, y + 4.2, { align: 'right' });
    y += 6;
  });

  y += 5;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text(
    `Taxable: Rs. ${fmt2(bill.taxableTotal)}   |   GST: Rs. ${fmt2(
      bill.cgstTotal + bill.sgstTotal + bill.igstTotal
    )}   |   Grand Total: Rs. ${fmt2(bill.grandTotal)}`,
    pageWidth - margin,
    y,
    { align: 'right' }
  );

  doc.save(`Karan_Purchase_${safeFileSlug(bill.entryNo)}_${bill.date}.pdf`);
}
