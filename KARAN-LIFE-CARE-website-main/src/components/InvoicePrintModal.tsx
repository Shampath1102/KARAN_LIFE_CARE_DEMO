import React from 'react';
import { Download, MessageCircle, Printer, Share2, X } from 'lucide-react';
import { downloadSaleInvoicePdf } from '../services/invoicePdfExport';
import { CompanyProfile, Item, Party, SaleInvoice } from '../types/erp';
import {
  buildWhatsAppShareUrl,
  formatDateDisplay,
  formatINR,
} from '../utils/formatters';
import { A4InvoiceSheet } from './A4InvoiceSheet';

interface InvoicePrintModalProps {
  invoice: SaleInvoice | null;
  company: CompanyProfile;
  parties?: Party[];
  items?: Item[];
  onClose: () => void;
}

export const InvoicePrintModal: React.FC<InvoicePrintModalProps> = ({
  invoice,
  company,
  parties = [],
  items = [],
  onClose,
}) => {
  if (!invoice) return null;

  const customer = parties.find((p) => p.id === invoice.partyId);
  const whatsappUrl = buildWhatsAppShareUrl(
    invoice,
    company,
    customer?.phone || invoice.partyPhone
  );

  const handleNativeShare = async () => {
    if (!navigator.share) return;
    const summary = `${company.name} | Invoice ${invoice.invoiceNo} | Date: ${formatDateDisplay(
      invoice.date
    )} | Customer: ${invoice.partyName} | Total: ${formatINR(invoice.grandTotal)} | UPI: ${
      company.upiId
    }`;
    try {
      await navigator.share({
        title: `Invoice ${invoice.invoiceNo} - ${company.name}`,
        text: summary,
      });
    } catch {
      // User dismissed native share sheet
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/60 p-2 sm:p-4">
      <div className="print-only-sheet w-full max-w-[1220px] rounded-xl border border-slate-200 bg-white p-3 shadow-2xl sm:p-5">
        {/* Modal Controls */}
        <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              A4 Horizontal (Landscape) GST Invoice · {invoice.invoiceNo}
            </h3>
            <p className="text-xs text-slate-500">
              Formatted for A4 Landscape Laser Printing with GST / CGST / SGST / IGST Breakdown &amp; UPI QR
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#179642] px-4 py-2 text-xs font-semibold text-white hover:bg-[#137c36] whitespace-nowrap"
            >
              <MessageCircle className="h-4 w-4" />
              <span>Share on WhatsApp</span>
            </a>

            {typeof navigator !== 'undefined' && typeof navigator.share === 'function' && (
              <button
                type="button"
                onClick={handleNativeShare}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Share2 className="h-4 w-4" />
                <span>Share</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => void downloadSaleInvoicePdf(invoice, company, customer, items)}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-[#0B2A63] bg-white px-4 py-2 text-xs font-semibold text-[#0B2A63] hover:bg-slate-50 whitespace-nowrap"
            >
              <Download className="h-4 w-4" />
              <span>Download PDF</span>
            </button>

            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#0B2A63] px-4 py-2 text-xs font-semibold text-white hover:bg-[#08204c] whitespace-nowrap"
            >
              <Printer className="h-4 w-4" />
              <span>Print A4 Landscape</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <X className="h-4 w-4" />
              <span>Close</span>
            </button>
          </div>
        </div>

        {/* Horizontal A4 Landscape Tax Invoice + Tearable Acknowledgement Slip */}
        <div className="overflow-x-auto">
          <A4InvoiceSheet
            invoice={invoice}
            company={company}
            customer={customer}
            items={items}
          />
        </div>
      </div>
    </div>
  );
};
