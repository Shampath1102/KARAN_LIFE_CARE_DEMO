import React, { useEffect, useState } from 'react';
import { Scissors } from 'lucide-react';
import { CompanyProfile, Item, Party, SaleInvoice } from '../types/erp';
import {
  amountToIndianWords,
  computeGstSlabSummary,
  formatDateDisplay,
  formatExpiryDisplay,
  formatINR,
  formatNumber,
  getIndianStateLabel,
} from '../utils/formatters';
import {
  KARAN_DEFAULT_QR_PATH,
  KARAN_DEFAULT_UPI_ID,
  KARAN_LOGO_PATH,
  KARAN_QR_PAYEE_NAME,
  resolveInvoiceQrDataUrl,
} from '../utils/invoiceAssets';

interface A4InvoiceSheetProps {
  invoice: SaleInvoice;
  company: CompanyProfile;
  customer?: Party;
  items?: Item[];
  previewZoom?: number;
}

export const A4InvoiceSheet: React.FC<A4InvoiceSheetProps> = ({
  invoice,
  company,
  customer,
  items = [],
  previewZoom,
}) => {
  const [upiQrDataUrl, setUpiQrDataUrl] = useState<string>('');

  useEffect(() => {
    let active = true;
    resolveInvoiceQrDataUrl(company, invoice.grandTotal, invoice.invoiceNo)
      .then((url) => {
        if (active) setUpiQrDataUrl(url);
      })
      .catch(() => {
        if (active) setUpiQrDataUrl(KARAN_DEFAULT_QR_PATH);
      });

    return () => {
      active = false;
    };
  }, [invoice, company]);

  const slabRows = computeGstSlabSummary(invoice);
  const slabCgstSum = +slabRows.reduce((s, r) => s + r.cgstAmt, 0).toFixed(2);
  const slabSgstSum = +slabRows.reduce((s, r) => s + r.sgstAmt, 0).toFixed(2);
  const slabIgstSum = +slabRows.reduce((s, r) => s + r.igstAmt, 0).toFixed(2);
  const effectiveCgstTotal = invoice.cgstTotal > 0 ? invoice.cgstTotal : slabCgstSum;
  const effectiveSgstTotal = invoice.sgstTotal > 0 ? invoice.sgstTotal : slabSgstSum;
  const effectiveIgstTotal = invoice.igstTotal > 0 ? invoice.igstTotal : slabIgstSum;
  const totalGstSum = +(effectiveCgstTotal + effectiveSgstTotal + effectiveIgstTotal).toFixed(2);
  const totalQty = invoice.lines.reduce((s, l) => s + l.qty, 0);
  const totalFree = invoice.lines.reduce((s, l) => s + l.freeQty, 0);
  const avgDiscPct =
    invoice.subTotal > 0 ? +((invoice.totalDiscount / invoice.subTotal) * 100).toFixed(2) : 0;
  const totalTaxAmt = totalGstSum;
  const netPayableBeforeRound = +(invoice.taxableTotal + totalTaxAmt).toFixed(2);
  const balanceDue = Math.max(0, +(invoice.grandTotal - (invoice.paidAmount || 0)).toFixed(2));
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

  return (
    <div
      className="a4-invoice-paper print-invoice-scale flex min-w-[1120px] items-stretch bg-white text-slate-950"
      style={previewZoom && previewZoom !== 1 ? { zoom: previewZoom } : undefined}
    >
      <div className="min-w-[875px] flex-1 border-[1.5px] border-slate-900 bg-white text-[10.5px] leading-tight text-slate-950">
        {/* TOP 3-SECTION HEADER GRID */}
        <div className="grid grid-cols-12 border-b-[1.5px] border-slate-900">
          {/* Left Box: Premium Logo Letterhead & Company Details (4 cols) */}
          <div className="col-span-4 border-r border-slate-900 p-2">
            <div className="mb-1.5 border-b border-slate-200 bg-white pb-1.5 text-center">
              <img
                src={KARAN_LOGO_PATH}
                alt={company.name}
                referrerPolicy="no-referrer"
                className="mx-auto h-[54px] w-auto max-w-full object-contain"
              />
              {company.name.trim().toUpperCase() !== 'KARAN LIFE CARE' && (
                <div className="mt-0.5 text-[13px] font-extrabold uppercase tracking-tight text-slate-950">
                  {company.name}
                </div>
              )}
            </div>
            <div className="space-y-0.5 text-[10.5px] leading-snug text-slate-900">
              <div>{company.address}</div>
              <div>Email: {company.email}</div>
              <div className="text-[10.5px] font-bold">
                D.L.NO : <span className="font-mono">{company.dlNo1}, {company.dlNo2}</span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-x-2 text-[10.5px] font-bold">
                <span>
                  GSTIN : <span className="font-mono">{company.gstin}</span>
                </span>
                <span>
                  Phone : <span className="font-mono">{company.phone}</span>
                </span>
              </div>
            </div>
          </div>

          {/* Center Box: Invoice Type, Payment Mode, State Code, LR, Invoice No, Invoice Date (4 cols) */}
          <div className="col-span-4 grid grid-cols-12 border-r border-slate-900 text-[10.5px]">
            {/* Row 1 */}
            <div className="col-span-6 flex items-center justify-center border-b border-r border-slate-900 px-2 py-1.5 text-[14px] font-extrabold tracking-wide">
              {titleLabel}
            </div>
            <div className="col-span-6 flex items-center justify-center border-b border-slate-900 px-2 py-1.5 text-center text-[10.5px] font-bold">
              State Code: {stateLabel}
            </div>

            {/* Row 2 */}
            <div className="col-span-6 flex items-center justify-center border-b border-r border-slate-900 px-2 py-1.5 text-[13px] font-extrabold uppercase">
              {invoice.paymentMode}
            </div>
            <div className="col-span-6 flex flex-col items-center justify-center border-b border-slate-900 px-2 py-1 text-center text-[10px]">
              <div className="font-semibold">L.R.No. {invoice.lrNo || '-'}</div>
              <div>
                DATE: {invoice.lrDate ? formatDateDisplay(invoice.lrDate) : formatDateDisplay(invoice.date)}
              </div>
            </div>

            {/* Row 3: Merged Invoice No Row */}
            <div className="col-span-4 flex items-center border-b border-r border-slate-900 px-2 py-1.5 text-[11.5px] font-bold">
              Invoice No
            </div>
            <div className="col-span-8 flex items-center justify-center border-b border-slate-900 px-2 py-1.5 font-mono text-[13.5px] font-extrabold tracking-wide whitespace-nowrap">
              {invoice.invoiceNo}
            </div>

            {/* Row 4: Merged Invoice Date Row */}
            <div className="col-span-4 flex items-center border-r border-slate-900 px-2 py-1.5 text-[11.5px] font-bold">
              Invoice Date
            </div>
            <div className="col-span-8 flex items-center justify-center px-2 py-1.5 font-mono text-[13.5px] font-extrabold tracking-wide whitespace-nowrap">
              {formatDateDisplay(invoice.date)}
            </div>
          </div>

          {/* Right Box: Buyer / Party Details (4 cols) */}
          <div className="col-span-4 p-2 text-[10px] leading-snug">
            <div className="text-[9.5px] font-bold">Party Name:</div>
            <div className="text-[12.5px] font-extrabold uppercase text-slate-950">
              {invoice.partyName}
            </div>
            <div className="mt-0.5 text-slate-900">
              {invoice.partyAddress || customer?.address || 'Local Counter Sale'}
            </div>
            <div className="mt-1">
              PHONE. : <span className="font-mono font-bold">{customer?.phone || invoice.partyPhone || '-'}</span>
            </div>
            {isDoctorCustomer && (
              <div>
                DOCTOR REG. NO. :{' '}
                <span className="font-mono font-bold">{doctorRegNo || '-'}</span>
              </div>
            )}
            <div>
              D.L.NO: <span className="font-mono font-bold">{invoice.partyDlNo || '-'}</span>
            </div>
            <div className="text-[10.5px] font-bold">
              GSTIN : <span className="font-mono">{invoice.partyGstin || 'Unregistered'}</span>
            </div>
          </div>
        </div>

        {/* LINE ITEMS TABLE (16-COLUMN HORIZONTAL PHARMA FORMAT) */}
        <table className="w-full table-fixed border-collapse text-[10.5px]">
          <thead>
            <tr className="border-b border-slate-900 bg-slate-50 font-bold text-slate-950">
              <th rowSpan={2} className="w-[24px] border-r border-slate-900 px-0.5 py-1 text-center">
                Sno
              </th>
              <th rowSpan={2} className="w-[50px] border-r border-slate-900 px-0.5 py-1 text-left">
                HSN
              </th>
              <th
                rowSpan={2}
                className="w-[148px] border-r border-slate-900 px-1 py-1 text-left text-[12px] font-extrabold"
              >
                Product Name
              </th>
              <th rowSpan={2} className="w-[46px] border-r border-slate-900 px-0.5 py-1 text-left">
                PACK
              </th>
              <th rowSpan={2} className="w-[52px] border-r border-slate-900 px-0.5 py-1 text-left">
                MFG
              </th>
              <th rowSpan={2} className="w-[28px] border-r border-slate-900 px-0.5 py-1 text-center">
                DIV.
              </th>
              <th rowSpan={2} className="w-[56px] border-r border-slate-900 px-0.5 py-1 text-left">
                Batch
              </th>
              <th rowSpan={2} className="w-[36px] border-r border-slate-900 px-0.5 py-1 text-center">
                Exp
              </th>
              <th rowSpan={2} className="w-[34px] border-r border-slate-900 px-0.5 py-1 text-right">
                Qty.
              </th>
              <th rowSpan={2} className="w-[30px] border-r border-slate-900 px-0.5 py-1 text-right">
                Free
              </th>
              <th rowSpan={2} className="w-[46px] border-r border-slate-900 px-0.5 py-1 text-right">
                M.R.P.
              </th>
              <th rowSpan={2} className="w-[48px] border-r border-slate-900 px-0.5 py-1 text-right">
                RATE
              </th>
              <th rowSpan={2} className="w-[56px] border-r border-slate-900 px-0.5 py-1 text-right">
                AMOUNT
              </th>
              <th rowSpan={2} className="w-[58px] border-r border-slate-900 px-0.5 py-1 text-right">
                <div>TAXABLE</div>
                <div className="text-[9px] font-semibold">Value</div>
              </th>
              <th colSpan={2} className="w-[81px] border-b border-r border-slate-900 px-0.5 py-0.5 text-center">
                GST
              </th>
              <th
                rowSpan={2}
                className="w-[82px] px-1 py-1 text-right text-[12px] font-extrabold"
              >
                AMOUNT
              </th>
            </tr>
            <tr className="border-b-[1.5px] border-slate-900 bg-slate-50 text-[9.5px] font-bold text-slate-950">
              <th className="w-[30px] border-r border-slate-900 px-0.5 py-0.5 text-center">%</th>
              <th className="w-[51px] border-r border-slate-900 px-0.5 py-0.5 text-right">
                TAX AMT
              </th>
            </tr>
          </thead>
          <tbody>
            {invoice.lines.map((l, idx) => {
              const matchedItem = items.find((i) => i.id === l.itemId);
              const mfgLabel = (l.mfg || matchedItem?.company || '-').slice(0, 10);
              const divLabel = (l.division || matchedItem?.rackLocation || 'KLC').slice(0, 4);
              const batchLabel = (l.batchNo || '-').slice(0, 10);
              const grossAmount = +(l.qty * l.rate).toFixed(2);
              const lineTax = +(l.cgstAmount + l.sgstAmount + l.igstAmount).toFixed(2);
              return (
                <tr key={l.id} className="border-b border-slate-300">
                  <td className="border-r border-slate-900 px-0.5 py-1.5 text-center font-mono text-[10.5px] tabular-nums">
                    {idx + 1}
                  </td>
                  <td className="truncate border-r border-slate-900 px-1 py-1.5 font-mono text-[10.5px] tabular-nums">
                    {l.hsn}
                  </td>
                  <td className="truncate border-r border-slate-900 px-1.5 py-1.5 text-[12.5px] font-extrabold uppercase text-slate-950">
                    {l.itemName}
                  </td>
                  <td className="truncate border-r border-slate-900 px-1 py-1.5 text-[10.5px] uppercase">
                    {l.packing}
                  </td>
                  <td className="truncate border-r border-slate-900 px-1 py-1.5 text-[10.5px] uppercase">
                    {mfgLabel}
                  </td>
                  <td className="border-r border-slate-900 px-0.5 py-1.5 text-center text-[10px] uppercase">
                    {divLabel}
                  </td>
                  <td className="truncate border-r border-slate-900 px-1 py-1.5 font-mono text-[10.5px] tabular-nums">
                    {batchLabel}
                  </td>
                  <td className="border-r border-slate-900 px-0.5 py-1.5 text-center font-mono text-[10.5px] tabular-nums">
                    {formatExpiryDisplay(l.expiry)}
                  </td>
                  <td className="border-r border-slate-900 px-1 py-1.5 text-right font-mono text-[11.5px] font-bold tabular-nums">
                    {l.qty}
                  </td>
                  <td className="border-r border-slate-900 px-1 py-1.5 text-right font-mono text-[10.5px] font-semibold tabular-nums">
                    {l.freeQty}
                  </td>
                  <td className="border-r border-slate-900 px-1 py-1.5 text-right font-mono text-[10.5px] tabular-nums">
                    {formatNumber(l.mrp)}
                  </td>
                  <td className="border-r border-slate-900 px-1 py-1.5 text-right font-mono text-[11px] font-semibold tabular-nums">
                    {formatNumber(l.rate)}
                  </td>
                  <td className="border-r border-slate-900 px-1 py-1.5 text-right font-mono text-[11px] tabular-nums">
                    {formatNumber(grossAmount)}
                  </td>
                  <td className="border-r border-slate-900 px-1 py-1.5 text-right font-mono text-[11px] font-semibold tabular-nums">
                    {formatNumber(l.taxableAmount)}
                  </td>
                  <td className="border-r border-slate-900 px-0.5 py-1.5 text-center font-mono text-[10.5px] tabular-nums">
                    {l.gstRate.toFixed(1)}
                  </td>
                  <td className="border-r border-slate-900 px-1 py-1.5 text-right font-mono text-[11px] font-semibold tabular-nums">
                    {formatNumber(lineTax)}
                  </td>
                  <td className="px-1.5 py-1.5 text-right font-mono text-[13.5px] font-extrabold text-slate-950 tabular-nums">
                    {formatNumber(l.totalAmount)}
                  </td>
                </tr>
              );
            })}

            {/* Minimum vertical spacing rows for crisp full-sheet horizontal box look */}
            {Array.from({ length: Math.max(0, 8 - invoice.lines.length) }).map((_, emptyIdx) => (
              <tr key={`pad_${emptyIdx}`} className="h-[20px]">
                <td className="border-r border-slate-900" />
                <td className="border-r border-slate-900" />
                <td className="border-r border-slate-900" />
                <td className="border-r border-slate-900" />
                <td className="border-r border-slate-900" />
                <td className="border-r border-slate-900" />
                <td className="border-r border-slate-900" />
                <td className="border-r border-slate-900" />
                <td className="border-r border-slate-900" />
                <td className="border-r border-slate-900" />
                <td className="border-r border-slate-900" />
                <td className="border-r border-slate-900" />
                <td className="border-r border-slate-900" />
                <td className="border-r border-slate-900" />
                <td className="border-r border-slate-900" />
                <td className="border-r border-slate-900" />
                <td />
              </tr>
            ))}
          </tbody>
        </table>

        {/* BOTTOM TAX SLAB BREAKDOWN + ITEM STATS + FINANCIAL TOTALS */}
        <div className="grid grid-cols-12 border-t-[1.5px] border-slate-900">
          {/* Left: GST / CGST / SGST / Total GST Slab Summary (7 cols) */}
          <div className="col-span-7 border-r border-slate-900">
            <table className="w-full border-collapse text-[11px]">
              <thead>
                <tr className="border-b border-slate-900 bg-slate-50 text-[11.5px] font-bold">
                  <th className="border-r border-slate-400 px-2 py-1 text-center">CLASS</th>
                  <th className="border-r border-slate-400 px-2 py-1 text-right">TOTAL</th>
                  <th className="border-r border-slate-400 px-2 py-1 text-right">CGST %</th>
                  <th className="border-r border-slate-400 px-2 py-1 text-right">CGST</th>
                  <th className="border-r border-slate-400 px-2 py-1 text-right">SGST %</th>
                  <th className="border-r border-slate-400 px-2 py-1 text-right">SGST</th>
                  <th className="px-2 py-1 text-right">TOTAL GST</th>
                </tr>
              </thead>
              <tbody>
                {slabRows.map((row) => (
                  <tr key={row.rate} className="border-b border-slate-300 font-mono tabular-nums">
                    <td className="border-r border-slate-400 px-2 py-1 font-sans font-bold">
                      {row.label}
                    </td>
                    <td className="border-r border-slate-400 px-2 py-1 text-right font-semibold">
                      {formatNumber(row.taxable)}
                    </td>
                    <td className="border-r border-slate-400 px-2 py-1 text-right font-semibold">
                      {row.cgstPct.toFixed(1)}%
                    </td>
                    <td className="border-r border-slate-400 px-2 py-1 text-right font-semibold">
                      {formatNumber(row.cgstAmt)}
                    </td>
                    <td className="border-r border-slate-400 px-2 py-1 text-right font-semibold">
                      {row.sgstPct.toFixed(1)}%
                    </td>
                    <td className="border-r border-slate-400 px-2 py-1 text-right font-semibold">
                      {formatNumber(row.sgstAmt)}
                    </td>
                    <td className="px-2 py-1 text-right font-semibold">
                      {formatNumber(row.totalGstAmt)}
                    </td>
                  </tr>
                ))}
                <tr className="bg-slate-50 font-mono text-[11.5px] font-extrabold tabular-nums">
                  <td className="border-r border-slate-400 px-2 py-1.5 text-center font-sans">
                    TOTAL
                  </td>
                  <td className="border-r border-slate-400 px-2 py-1.5 text-right">
                    {formatNumber(invoice.taxableTotal)}
                  </td>
                  <td className="border-r border-slate-400 px-2 py-1.5" />
                  <td className="border-r border-slate-400 px-2 py-1.5 text-right">
                    {formatNumber(effectiveCgstTotal)}
                  </td>
                  <td className="border-r border-slate-400 px-2 py-1.5" />
                  <td className="border-r border-slate-400 px-2 py-1.5 text-right">
                    {formatNumber(effectiveSgstTotal)}
                  </td>
                  <td className="px-2 py-1.5 text-right">{formatNumber(totalGstSum)}</td>
                </tr>
              </tbody>
            </table>
          </div>

          {/* Center: Item & Qty Totals (2 cols) */}
          <div className="col-span-2 flex flex-col justify-center space-y-1.5 border-r border-slate-900 px-2.5 py-2 text-[10.5px]">
            <div className="flex justify-between">
              <span className="font-semibold">Total Item :</span>
              <span className="font-mono text-[11.5px] font-extrabold tabular-nums">
                {invoice.lines.length}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="font-semibold">Total Qty :</span>
              <span className="font-mono text-[11.5px] font-extrabold tabular-nums">
                {totalQty}
                {totalFree > 0 ? `+${totalFree}F` : ''}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="font-semibold">Disc % :</span>
              <span className="font-mono font-bold tabular-nums">{avgDiscPct}%</span>
            </div>
            <div className="flex justify-between">
              <span className="font-semibold">Round Off :</span>
              <span className="font-mono tabular-nums">
                {invoice.roundOff >= 0 ? '+' : ''}
                {invoice.roundOff.toFixed(2)}
              </span>
            </div>
          </div>

          {/* Right: Financial Payable Summary + Grand Total (3 cols) */}
          <div className="col-span-3 flex flex-col justify-between text-[10.5px]">
            <div className="flex items-center justify-between border-b border-slate-900 bg-slate-50 px-2.5 py-1 text-[11.5px] font-extrabold">
              <span>TOTAL:</span>
              <span className="font-mono tabular-nums">{formatNumber(invoice.subTotal)}</span>
            </div>
            <div className="space-y-0.5 px-2.5 py-1 font-mono tabular-nums">
              <div className="flex justify-between">
                <span className="font-sans font-semibold">DIS AMT. :</span>
                <span className="font-semibold">{formatNumber(invoice.totalDiscount)}</span>
              </div>
              <div className="flex justify-between">
                <span className="font-sans font-semibold">CGST PAYABLE :</span>
                <span className="font-bold">{formatNumber(effectiveCgstTotal)}</span>
              </div>
              <div className="flex justify-between">
                <span className="font-sans font-semibold">SGST PAYABLE :</span>
                <span className="font-bold">{formatNumber(effectiveSgstTotal)}</span>
              </div>
              <div className="flex justify-between">
                <span className="font-sans font-semibold">IGST PAYABLE :</span>
                <span className="font-bold">{formatNumber(effectiveIgstTotal)}</span>
              </div>
              <div className="flex justify-between">
                <span className="font-sans font-semibold">PAYABLE :</span>
                <span className="font-bold">{formatNumber(netPayableBeforeRound)}</span>
              </div>
              <div className="flex justify-between">
                <span className="font-sans font-semibold">CR/DR NOTE :</span>
                <span>
                  {invoice.billType === 'credit-note'
                    ? formatNumber(invoice.grandTotal)
                    : '0.00'}
                </span>
              </div>
            </div>
            <div className="flex items-center justify-between border-t border-slate-900 bg-slate-50 px-2.5 py-1.5 text-[14px] font-extrabold text-[#0B2A63]">
              <span>GRAND TOTAL</span>
              <span className="font-mono tabular-nums">{formatINR(invoice.grandTotal)}</span>
            </div>
          </div>
        </div>

        {/* AMOUNT IN WORDS STRIP */}
        <div className="border-t border-slate-900 px-2.5 py-1.5 text-[11.5px] font-extrabold">
          In Words: {amountToIndianWords(invoice.grandTotal)}
        </div>

        {/* BANK ACCOUNT DETAILS STRIP */}
        <div className="border-t border-slate-900 bg-slate-50 px-2.5 py-1 text-[9.5px] font-bold uppercase tracking-wide">
          {company.bankName} &nbsp; A/C NO: <span className="font-mono">{company.accountNo}</span>{' '}
          &nbsp; IFSC CODE: <span className="font-mono">{company.ifsc}</span> &nbsp; UPI:{' '}
          <span className="font-mono lowercase">{company.upiId}</span>
        </div>

        {/* FOOTER: TERMS + WARRANTY | BANK QR | AUTHORISED SIGNATORY */}
        <div className="grid grid-cols-12 border-t border-slate-900">
          <div className="col-span-6 border-r border-slate-900 p-2 text-[9px] leading-snug">
            <div className="font-bold">Terms &amp; Conditions :</div>
            <div className="whitespace-pre-line text-slate-800">{company.terms}</div>
            <div className="mt-1 text-slate-700">
              On the basis of the warranty given to us by the suppliers, We do hereby give the
              warranty that the goods supplied herein do not contravene in any way the
              provisions of Section 18 of Drugs Act, 1940.
            </div>
          </div>

          <div className="col-span-3 flex items-center justify-between gap-2 border-r border-slate-900 p-2">
            <div className="min-w-0 space-y-0.5">
              <div className="text-[11px] font-extrabold text-slate-950">Bank QR:</div>
              {!company.bankQrDataUrl && (
                <div className="text-[10px] font-bold text-slate-900">{KARAN_QR_PAYEE_NAME}</div>
              )}
              <div className="break-all font-mono text-[9.5px] font-semibold text-slate-700">
                {company.upiId || KARAN_DEFAULT_UPI_ID}
              </div>
              <div className="text-[9px] text-slate-500">Scan to pay via UPI</div>
            </div>
            <img
              src={upiQrDataUrl || KARAN_DEFAULT_QR_PATH}
              alt="UPI Payment QR"
              referrerPolicy="no-referrer"
              className="h-[88px] w-[88px] shrink-0 rounded border border-slate-300 bg-white object-contain p-0.5"
            />
          </div>

          <div className="col-span-3 flex flex-col justify-between p-2.5 text-center">
            <div className="text-[13px] font-extrabold uppercase tracking-wide text-slate-950">
              FOR {company.name}
            </div>
            <div className="mt-10 text-[12px] font-bold text-slate-900">
              Authorised Signatory
            </div>
          </div>
        </div>
      </div>

      {/* TEARABLE PERFORATION LINE */}
      <div className="flex w-[18px] shrink-0 flex-col items-center justify-between py-2 text-slate-500">
        <Scissors className="h-3.5 w-3.5 rotate-90" />
        <div className="my-1 flex-1 border-l-[1.5px] border-dashed border-slate-500" />
        <span className="my-1 -rotate-90 whitespace-nowrap text-[8px] font-bold tracking-widest text-slate-500">
          TEAR HERE
        </span>
        <div className="my-1 flex-1 border-l-[1.5px] border-dashed border-slate-500" />
        <Scissors className="h-3.5 w-3.5 -rotate-90" />
      </div>

      {/* RIGHT SIDE: TEARABLE ACKNOWLEDGEMENT & PAYMENT COLLECTION SLIP */}
      <div className="flex w-[227px] shrink-0 flex-col justify-between border-[1.5px] border-slate-900 bg-white text-[10px] leading-tight text-slate-950">
        <div>
          <div className="border-b border-slate-900 p-1.5 text-center">
            <img
              src={KARAN_LOGO_PATH}
              alt={company.name}
              referrerPolicy="no-referrer"
              className="mx-auto h-[30px] w-auto max-w-full object-contain"
            />
            <div className="mt-0.5 text-[9px] font-semibold text-slate-700">
              Ph: {company.phone} · GSTIN: {company.gstin}
            </div>
          </div>
          <div className="border-b border-slate-900 bg-slate-50 px-2 py-1 text-center">
            <div className="text-[11.5px] font-extrabold tracking-wide text-slate-950">
              ACKNOWLEDGEMENT SLIP
            </div>
            <div className="text-[8.5px] font-semibold uppercase text-slate-600">
              {titleLabel} · Payment Collection Copy
            </div>
          </div>

          {/* Invoice & Party Details */}
          <div className="space-y-1 border-b border-slate-900 p-2 text-[10px]">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-600">Invoice No:</span>
              <span className="font-mono text-[11px] font-extrabold">{invoice.invoiceNo}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-600">Date:</span>
              <span className="font-mono font-bold">{formatDateDisplay(invoice.date)}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-600">Mode / Items:</span>
              <span className="font-bold">
                {invoice.paymentMode} · {invoice.lines.length} ({totalQty}
                {totalFree > 0 ? `+${totalFree}F` : ''})
              </span>
            </div>
            <div className="border-t border-slate-200 pt-1">
              <div className="text-[9px] font-bold text-slate-600">Party Name:</div>
              <div className="text-[11px] font-extrabold uppercase leading-snug text-slate-950">
                {invoice.partyName}
              </div>
              <div className="mt-0.5 text-[9.5px] text-slate-700">
                Ph: <span className="font-mono font-bold">{customer?.phone || invoice.partyPhone || '-'}</span>
              </div>
              {isDoctorCustomer && (
                <div className="text-[9px] text-slate-700">
                  Reg. No.: <span className="font-mono font-bold">{doctorRegNo || '-'}</span>
                </div>
              )}
              <div className="text-[9px] text-slate-700">
                GSTIN: <span className="font-mono">{invoice.partyGstin || 'Unregistered'}</span>
              </div>
            </div>
          </div>

          {/* Payables Summary */}
          <div className="border-b border-slate-900">
            <div className="border-b border-slate-900 bg-slate-50 px-2 py-1 text-center text-[10px] font-extrabold tracking-wide">
              PAYABLES SUMMARY
            </div>
            <div className="space-y-0.5 px-2 py-1.5 font-mono text-[10px] tabular-nums">
              <div className="flex justify-between">
                <span className="font-sans font-semibold">Sub Total:</span>
                <span>{formatNumber(invoice.subTotal)}</span>
              </div>
              <div className="flex justify-between">
                <span className="font-sans font-semibold">Discount (-):</span>
                <span>{formatNumber(invoice.totalDiscount)}</span>
              </div>
              <div className="flex justify-between">
                <span className="font-sans font-semibold">Taxable Val:</span>
                <span className="font-semibold">{formatNumber(invoice.taxableTotal)}</span>
              </div>
              <div className="flex justify-between">
                <span className="font-sans font-semibold">CGST:</span>
                <span>{formatNumber(effectiveCgstTotal)}</span>
              </div>
              <div className="flex justify-between">
                <span className="font-sans font-semibold">SGST:</span>
                <span>{formatNumber(effectiveSgstTotal)}</span>
              </div>
              <div className="flex justify-between">
                <span className="font-sans font-semibold">IGST:</span>
                <span>{formatNumber(effectiveIgstTotal)}</span>
              </div>
              <div className="flex justify-between">
                <span className="font-sans font-semibold">Round Off:</span>
                <span>
                  {invoice.roundOff >= 0 ? '+' : ''}
                  {invoice.roundOff.toFixed(2)}
                </span>
              </div>
            </div>
            <div className="flex items-center justify-between border-t border-slate-900 bg-slate-50 px-2 py-1.5 text-[12px] font-extrabold text-[#0B2A63]">
              <span>GRAND TOTAL</span>
              <span className="font-mono tabular-nums">{formatINR(invoice.grandTotal)}</span>
            </div>
            <div className="space-y-0.5 border-t border-slate-300 px-2 py-1 font-mono text-[10px] tabular-nums">
              <div className="flex justify-between">
                <span className="font-sans font-semibold">Paid Today:</span>
                <span>{formatNumber(invoice.paidAmount)}</span>
              </div>
              <div className="flex justify-between text-[11px] font-extrabold text-slate-950">
                <span className="font-sans">BALANCE DUE:</span>
                <span>{formatINR(balanceDue)}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Payment Collection Write-in & Receiver Sign-off */}
        <div className="flex flex-1 flex-col justify-between p-2 text-[9.5px]">
          <div className="space-y-1.5">
            <div className="border-b border-slate-300 pb-0.5 text-[9.5px] font-extrabold uppercase text-slate-800">
              Payment Collection Details
            </div>
            <div className="flex items-end justify-between gap-1">
              <span className="font-semibold">Recd. Amt:</span>
              <span className="flex-1 border-b border-dotted border-slate-700" />
            </div>
            <div className="flex items-end justify-between gap-1">
              <span className="font-semibold">Date:</span>
              <span className="flex-1 border-b border-dotted border-slate-700" />
            </div>
            <div className="flex items-center justify-between text-[9px] font-semibold">
              <span>Mode:</span>
              <span>[ ] Cash &nbsp;[ ] UPI &nbsp;[ ] Chq</span>
            </div>
            <div className="flex items-end justify-between gap-1">
              <span className="font-semibold">Ref / Chq:</span>
              <span className="flex-1 border-b border-dotted border-slate-700" />
            </div>
          </div>

          <div className="mt-3 space-y-2 border-t border-slate-300 pt-1.5">
            <div className="text-[8.5px] text-slate-600">
              Goods &amp; bill received in good condition.
            </div>
            <div className="pt-5 text-center text-[10px] font-bold">
              Receiver&apos;s Sign
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
