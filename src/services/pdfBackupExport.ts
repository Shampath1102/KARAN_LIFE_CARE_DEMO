import { jsPDF } from 'jspdf';
import { ErpDatabase } from '../types/erp';
import {
  computePartyBalance,
  downloadCsvFile,
  formatDateDisplay,
  formatExpiryDisplay,
} from '../utils/formatters';

function fmtRs(n: number): string {
  return `Rs. ${Number(n || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

/**
 * Generates an offline multi-section A4 PDF backup of the entire Karan Life Care ledger
 * (Company Info, Stock & Batches, Sales Register, Purchase Register, Party Balances).
 */
export function exportFullBackupPdf(db: ErpDatabase): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = 210;
  const margin = 12;
  let y = 14;

  const ensureSpace = (needed: number) => {
    if (y + needed > 282) {
      doc.addPage();
      y = 14;
    }
  };

  // Header Banner
  doc.setFillColor(11, 42, 99);
  doc.rect(margin, y, pageWidth - margin * 2, 22, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(`${db.company.name} — FULL ERP BACKUP`, margin + 4, y + 8);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text(
    `GSTIN: ${db.company.gstin}  |  DL: ${db.company.dlNo1} / ${db.company.dlNo2}  |  Ph: ${db.company.phone}`,
    margin + 4,
    y + 14
  );
  doc.text(`Generated: ${new Date().toLocaleString()}  |  Device: ${db.deviceLabel}`, margin + 4, y + 19);
  y += 28;

  // Section 1: Summary Metrics
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('1. Ledger Summary', margin, y);
  y += 5;

  const totalSales = db.sales.reduce((s, x) => s + x.grandTotal, 0);
  const totalPurchases = db.purchases.reduce((s, x) => s + x.grandTotal, 0);
  const stockPtr = db.items.reduce(
    (s, itm) => s + itm.batches.reduce((b, x) => b + x.qty * x.ptr, 0),
    0
  );

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(
    `Products: ${db.items.length}   |   Parties: ${db.parties.length}   |   Sales Bills: ${db.sales.length} (${fmtRs(totalSales)})`,
    margin,
    y
  );
  y += 5;
  doc.text(
    `Purchase Bills: ${db.purchases.length} (${fmtRs(totalPurchases)})   |   Stock Value (PTR): ${fmtRs(stockPtr)}`,
    margin,
    y
  );
  y += 8;

  // Section 2: Sales Register
  ensureSpace(16);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('2. Sales Register', margin, y);
  y += 5;
  doc.setFontSize(8);
  doc.setFillColor(241, 245, 249);
  doc.rect(margin, y - 3.5, pageWidth - margin * 2, 5.5, 'F');
  doc.text('Invoice No', margin + 2, y);
  doc.text('Date', margin + 32, y);
  doc.text('Customer', margin + 54, y);
  doc.text('Mode', margin + 124, y);
  doc.text('Taxable', margin + 152, y, { align: 'right' });
  doc.text('Total', pageWidth - margin - 2, y, { align: 'right' });
  y += 5;

  doc.setFont('helvetica', 'normal');
  for (const s of db.sales) {
    ensureSpace(6);
    doc.text(s.invoiceNo, margin + 2, y);
    doc.text(formatDateDisplay(s.date), margin + 32, y);
    doc.text(s.partyName.slice(0, 34), margin + 54, y);
    doc.text(s.paymentMode, margin + 124, y);
    doc.text(s.taxableTotal.toFixed(2), margin + 152, y, { align: 'right' });
    doc.text(s.grandTotal.toFixed(2), pageWidth - margin - 2, y, { align: 'right' });
    y += 5;
  }
  y += 5;

  // Section 3: Stock & Batches
  ensureSpace(16);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('3. Stock & Batch Master', margin, y);
  y += 5;
  doc.setFontSize(8);
  doc.setFillColor(241, 245, 249);
  doc.rect(margin, y - 3.5, pageWidth - margin * 2, 5.5, 'F');
  doc.text('Item Name', margin + 2, y);
  doc.text('Pack', margin + 54, y);
  doc.text('Batch', margin + 76, y);
  doc.text('Exp', margin + 98, y);
  doc.text('Pur', margin + 116, y, { align: 'right' });
  doc.text('Free', margin + 128, y, { align: 'right' });
  doc.text('Closing', margin + 144, y, { align: 'right' });
  doc.text('Pur.Rate', margin + 162, y, { align: 'right' });
  doc.text('PTR', margin + 178, y, { align: 'right' });
  doc.text('MRP', pageWidth - margin - 2, y, { align: 'right' });
  y += 5;

  doc.setFont('helvetica', 'normal');
  for (const itm of db.items) {
    for (const b of itm.batches) {
      ensureSpace(6);
      doc.text(itm.name.slice(0, 26), margin + 2, y);
      doc.text((itm.packing || '').slice(0, 10), margin + 54, y);
      doc.text(b.batchNo.slice(0, 10), margin + 76, y);
      doc.text(formatExpiryDisplay(b.expiry), margin + 98, y);
      doc.text(String(b.qty), margin + 116, y, { align: 'right' });
      doc.text(String(b.freeQty), margin + 128, y, { align: 'right' });
      doc.text(String(b.qty + b.freeQty), margin + 144, y, { align: 'right' });
      doc.text(b.purchaseRate.toFixed(2), margin + 162, y, { align: 'right' });
      doc.text(b.ptr.toFixed(2), margin + 178, y, { align: 'right' });
      doc.text(b.mrp.toFixed(2), pageWidth - margin - 2, y, { align: 'right' });
      y += 5;
    }
  }
  y += 5;

  // Section 4: Parties Balances
  ensureSpace(16);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('4. Parties Outstanding Balances', margin, y);
  y += 5;
  doc.setFontSize(8);
  doc.setFillColor(241, 245, 249);
  doc.rect(margin, y - 3.5, pageWidth - margin * 2, 5.5, 'F');
  doc.text('Party Name', margin + 2, y);
  doc.text('Type', margin + 86, y);
  doc.text('GSTIN', margin + 112, y);
  doc.text('Phone', margin + 148, y);
  doc.text('Balance', pageWidth - margin - 2, y, { align: 'right' });
  y += 5;

  doc.setFont('helvetica', 'normal');
  for (const p of db.parties) {
    ensureSpace(6);
    const bal = computePartyBalance(p, db.sales, db.purchases, db.vouchers);
    doc.text(p.name.slice(0, 42), margin + 2, y);
    doc.text(p.type.toUpperCase(), margin + 86, y);
    doc.text(p.gstin || '-', margin + 112, y);
    doc.text(p.phone || '-', margin + 148, y);
    doc.text(bal.toFixed(2), pageWidth - margin - 2, y, { align: 'right' });
    y += 5;
  }

  // Section 5: Expiry / Damaged Goods Write-Offs (if any)
  if ((db.writeOffs || []).length > 0) {
    y += 5;
    ensureSpace(16);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text('5. Expiry / Damaged Goods Write-Off Log', margin, y);
    y += 5;
    doc.setFontSize(8);
    doc.setFillColor(241, 245, 249);
    doc.rect(margin, y - 3.5, pageWidth - margin * 2, 5.5, 'F');
    doc.text('Ref No', margin + 2, y);
    doc.text('Date', margin + 28, y);
    doc.text('Product', margin + 50, y);
    doc.text('Batch', margin + 104, y);
    doc.text('Reason', margin + 128, y);
    doc.text('Qty Out', margin + 162, y, { align: 'right' });
    doc.text('Loss (PTR)', pageWidth - margin - 2, y, { align: 'right' });
    y += 5;

    doc.setFont('helvetica', 'normal');
    for (const w of db.writeOffs || []) {
      ensureSpace(6);
      doc.text(w.refNo, margin + 2, y);
      doc.text(formatDateDisplay(w.date), margin + 28, y);
      doc.text(w.itemName.slice(0, 26), margin + 50, y);
      doc.text(w.batchNo.slice(0, 10), margin + 104, y);
      doc.text(w.reason.toUpperCase(), margin + 128, y);
      doc.text(`-${w.totalQtyWrittenOff}`, margin + 162, y, { align: 'right' });
      doc.text(Number(w.lossPtrValue || 0).toFixed(2), pageWidth - margin - 2, y, { align: 'right' });
      y += 5;
    }
  }

  doc.save(`Karan_Life_Care_ERP_Backup_${new Date().toISOString().slice(0, 10)}.pdf`);
}

/**
 * Exports 4 clean Excel-ready CSV files (Sales, Purchases, Stock & Batches, Parties Ledger).
 */
export function exportFullCsvBundle(db: ErpDatabase): void {
  const dateTag = new Date().toISOString().slice(0, 10);

  downloadCsvFile(`Karan_Sales_Register_${dateTag}.csv`, [
    ['Invoice No', 'Date', 'Bill Type', 'Payment Mode', 'Customer', 'GSTIN', 'Taxable', 'CGST', 'SGST', 'IGST', 'Grand Total', 'Profit'],
    ...db.sales.map((s) => [
      s.invoiceNo,
      s.date,
      s.billType,
      s.paymentMode,
      s.partyName,
      s.partyGstin || 'Unregistered',
      s.taxableTotal,
      s.cgstTotal,
      s.sgstTotal,
      s.igstTotal,
      s.grandTotal,
      s.totalProfit ?? '',
    ]),
  ]);

  downloadCsvFile(`Karan_Stock_Batches_${dateTag}.csv`, [
    ['Product Name', 'Manufacturer', 'Pack Size', 'HSN', 'GST %', 'Batch No', 'Expiry', 'Purchased Qty', 'Free Qty', 'Closing Stock', 'Purchase Rate', 'PTR', 'MRP'],
    ...db.items.flatMap((itm) =>
      itm.batches.map((b) => [
        itm.name,
        itm.company,
        itm.packing,
        itm.hsn,
        itm.gstRate,
        b.batchNo,
        b.expiry,
        b.qty,
        b.freeQty,
        b.qty + b.freeQty,
        b.purchaseRate,
        b.ptr,
        b.mrp,
      ])
    ),
  ]);

  downloadCsvFile(`Karan_Purchase_Register_${dateTag}.csv`, [
    ['Entry No', 'Supplier Bill No', 'Date', 'Supplier', 'GSTIN', 'Mode', 'Taxable', 'GST', 'Grand Total'],
    ...db.purchases.map((p) => [
      p.entryNo,
      p.supplierBillNo,
      p.date,
      p.partyName,
      p.partyGstin || '-',
      p.paymentMode,
      p.taxableTotal,
      +(p.cgstTotal + p.sgstTotal + p.igstTotal).toFixed(2),
      p.grandTotal,
    ]),
  ]);

  downloadCsvFile(`Karan_Parties_Ledger_${dateTag}.csv`, [
    ['Party Name', 'Type', 'GSTIN', 'DL No', 'Phone', 'Address', 'Opening Balance', 'Current Balance'],
    ...db.parties.map((p) => [
      p.name,
      p.type,
      p.gstin,
      p.dlNo,
      p.phone,
      p.address,
      p.openingBalance,
      computePartyBalance(p, db.sales, db.purchases, db.vouchers),
    ]),
  ]);
}
