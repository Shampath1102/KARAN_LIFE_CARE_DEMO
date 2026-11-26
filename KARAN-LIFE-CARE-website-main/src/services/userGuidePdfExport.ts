import { jsPDF } from 'jspdf';
import { CompanyProfile } from '../types/erp';

/**
 * Generates and downloads a comprehensive, multi-page A4 PDF User Guidebook
 * covering what the software is, all menus & options, features & benefits,
 * daily routine steps, a complete Supplier->Customer worked example, and
 * how to view/download invoices and statements.
 */
export function downloadSoftwareGuidebookPdf(company?: CompanyProfile): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = 210;
  const pageHeight = 297;
  const margin = 12;
  const usableW = pageWidth - margin * 2; // 186mm
  const companyName = company?.name || 'KARAN LIFE CARE';

  let y = 14;

  const ensureSpace = (needed: number) => {
    if (y + needed > pageHeight - 16) {
      doc.addPage();
      y = 16;
    }
  };

  const addSectionHeader = (num: string, title: string, subtitle?: string) => {
    ensureSpace(20);
    y += 2;
    doc.setFillColor(11, 42, 99);
    doc.rect(margin, y, usableW, subtitle ? 12 : 8.5, 'F');
    doc.setFillColor(244, 174, 26); // Gold accent strip
    doc.rect(margin, y, 2.5, subtitle ? 12 : 8.5, 'F');

    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.text(`${num}. ${title}`, margin + 5, y + 5.8);

    if (subtitle) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.8);
      doc.setTextColor(219, 234, 254);
      doc.text(subtitle, margin + 5, y + 10.2);
    }
    y += (subtitle ? 12 : 8.5) + 4;
  };

  const addSubHeading = (text: string) => {
    ensureSpace(10);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(11, 42, 99);
    doc.text(text, margin, y);
    y += 4.8;
  };

  const addParagraph = (text: string, fontSize = 8.6, color: [number, number, number] = [30, 41, 59]) => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(fontSize);
    doc.setTextColor(color[0], color[1], color[2]);
    const lines = doc.splitTextToSize(text, usableW) as string[];
    for (const line of lines) {
      ensureSpace(5);
      doc.text(line, margin, y);
      y += 4.2;
    }
    y += 1.5;
  };

  const addBullet = (lead: string, body: string) => {
    doc.setFontSize(8.4);
    const fullText = lead ? `${lead}: ${body}` : body;
    const wrapped = doc.splitTextToSize(fullText, usableW - 6) as string[];
    ensureSpace(wrapped.length * 4.2 + 2);

    doc.setFillColor(23, 150, 66);
    doc.circle(margin + 2, y - 1.2, 0.9, 'F');

    wrapped.forEach((line, idx) => {
      if (idx === 0 && lead) {
        const prefix = `${lead}: `;
        const rest = line.startsWith(prefix) ? line.slice(prefix.length) : line;
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(15, 23, 42);
        if (line.startsWith(prefix)) {
          doc.text(prefix, margin + 5, y);
          const pw = doc.getTextWidth(prefix);
          doc.setFont('helvetica', 'normal');
          doc.setTextColor(51, 65, 85);
          doc.text(rest, margin + 5 + pw, y);
        } else {
          doc.text(line, margin + 5, y);
        }
      } else {
        doc.setFont('helvetica', 'normal');
        doc.setTextColor(51, 65, 85);
        doc.text(line, margin + 5, y);
      }
      y += 4.2;
    });
    y += 1;
  };

  const addCalloutBox = (title: string, lines: string[], bg: [number, number, number], border: [number, number, number], titleColor: [number, number, number]) => {
    doc.setFontSize(8.2);
    const wrappedAll: string[] = [];
    for (const l of lines) {
      const w = doc.splitTextToSize(l, usableW - 8) as string[];
      wrappedAll.push(...w);
    }
    const boxH = 8 + wrappedAll.length * 4.1 + 2;
    ensureSpace(boxH + 3);

    doc.setFillColor(bg[0], bg[1], bg[2]);
    doc.setDrawColor(border[0], border[1], border[2]);
    doc.roundedRect(margin, y, usableW, boxH, 1.5, 1.5, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.8);
    doc.setTextColor(titleColor[0], titleColor[1], titleColor[2]);
    doc.text(title, margin + 4, y + 5.5);

    let cy = y + 10;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.1);
    doc.setTextColor(30, 41, 59);
    for (const wl of wrappedAll) {
      doc.text(wl, margin + 4, cy);
      cy += 4.1;
    }
    y += boxH + 4;
  };

  // ==================== COVER / TITLE BANNER ====================
  doc.setFillColor(11, 42, 99);
  doc.rect(margin, y, usableW, 34, 'F');
  doc.setFillColor(23, 150, 66);
  doc.rect(margin, y + 32, usableW, 2, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(17);
  doc.text(`${companyName} ERP`, margin + 6, y + 11);
  doc.setFontSize(12);
  doc.setTextColor(244, 174, 26);
  doc.text('COMPLETE SOFTWARE USER GUIDEBOOK & OPERATIONS MANUAL', margin + 6, y + 18.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(226, 232, 240);
  doc.text(
    'Offline-First Pharmaceutical Wholesale & Retail Billing · Batch Inventory · GST Accounting & Auditor Filing',
    margin + 6,
    y + 24.5
  );
  doc.text(
    `GSTIN: ${company?.gstin || '33EDTPP0829N1ZU'}  |  DL: ${company?.dlNo1 || 'TN/VLR/20B/02415'} / ${company?.dlNo2 || 'TN/VLR/21B/02415'}  |  Ph: ${company?.phone || '7010371772'}`,
    margin + 6,
    y + 29.5
  );
  y += 40;

  // ==================== 1. WHAT IS THE SOFTWARE & OVERVIEW ====================
  addSectionHeader(
    '1',
    'What Is This Software? & System Overview',
    'Purpose, design philosophy, offline reliability, and multi-device workflow'
  );

  addParagraph(
    `${companyName} ERP is a dedicated, offline-first pharmaceutical wholesale and retail billing, batch inventory, party ledger, and GST accounting software. It combines the speed and structure of classic desktop pharmacy billing (MARG ERP style) with modern convenience on Windows Laptops, Android Tablets, and Mobile devices.`
  );
  addBullet(
    '100% Offline-Ready Storage',
    'All your medicines, batches, customers, suppliers, purchase bills, sale invoices, and vouchers are stored locally on your device inside IndexedDB and LocalStorage. Billing works even with zero internet connection.'
  );
  addBullet(
    'Zero Sample Data Clutter',
    'Starts clean so you can enter your real supplier bills, stock items, customers, and genuine tax invoices from Day 1 without dummy records.'
  );
  addBullet(
    'A4 Landscape GST Invoicing + Acknowledgement Slip',
    'Generates laser-ready A4 Horizontal GST Invoices featuring your company logo, Drug Licence numbers (20B & 21B), GSTIN, HSN & Batch/Expiry table, 5%/12%/18%/28% GST slab summary, dynamic UPI Payment QR code, and a right-side tearable Payment Collection Acknowledgement Slip.'
  );
  addBullet(
    'Complete GST & Stock Accountability',
    'Tracks every strip/bottle from Purchase Inward to Customer Sale (including Free scheme quantities), computes monthly Output GST vs. Input ITC paid to suppliers, and exports CA/Auditor-ready GSTR-1, GSTR-2B, GSTR-3B, and HSN PDF statements.'
  );

  // ==================== 2. SOFTWARE STRUCTURE & ALL 10 MENUS ====================
  addSectionHeader(
    '2',
    'Software Structure: All 10 Menus & Their Options',
    'Every menu in the left navigation sidebar, its keyboard shortcut, and what each menu contains'
  );

  const menus: Array<{ name: string; shortcut: string; options: string }> = [
    {
      name: '1. Command Center',
      shortcut: 'Alt+D',
      options:
        'Light Mode / Dark Mode Display Switcher; Live KPIs (Today Sales, Total Billed, Receivables, Payables, Inventory PTR Value); Quick Operations shortcuts; Download Offline .HTML, Backup PDF, Backup CSV & PDF Guidebook; Low Stock Alert (Per-Item Min Stock or Custom Threshold + WhatsApp/Copy Reorder List + Reorder+); Recent Sale Invoices & 90-Day Expiry Watchlist.',
    },
    {
      name: '2. Sale Bill (POS)',
      shortcut: 'Alt+N',
      options:
        'Two tabs: "New Sale Bill" & "Sales Register". Select Customer, Bill Date, Bill Type (Tax Invoice / Retail Bill / Credit Note), Payment Mode (Credit / Cash / UPI / Bank / Cheque), Transport/LR/Cases, Paid Amount, Notes. Search medicine & pick Batch (with Expiry & Stock preview). Enter Billed Qty, Free Qty, Rate (PTR), Discount %, GST %. Internal Profit Margin eye toggle (hidden on printout). Save, Print A4, Download PDF, or Share on WhatsApp.',
    },
    {
      name: '3. Purchase Entry',
      shortcut: 'Alt+P',
      options:
        'Two tabs: "New Purchase Entry" & "Purchase Register". Select Supplier, Entry No, Supplier Bill No, Date, Payment Mode. Quick-Add New Medicine inline (with Auto HSN & Pack presets). Enter Batch No, Expiry, Purchased Qty, Free Qty, Purchase Rate, Discount %, Auto PTR from MRP & Margin %, MRP, GST %. Saving automatically adds stock batches into Inventory and records Input GST ITC.',
    },
    {
      name: '4. Invoices & Bills',
      shortcut: 'Alt+V',
      options:
        'Switch between Customer Sales Ledger and Supplier Purchase Bills. View grouped "Party-wise" or "Date-wise". Filter by Party, From/To Date, or Search. Click any bill to view full line-item breakup, Print A4, Download PDF, or WhatsApp.',
    },
    {
      name: '5. A4 Invoice View',
      shortcut: 'Alt+A',
      options:
        'Full-screen A4 Horizontal (Landscape) printable invoice viewer. Filter by Customer, Month, or Invoice No; Next/Prev bill navigation; Zoom controls (75% / 85% / 100%). Includes full Tax Invoice + Bank/UPI QR + Tearable Acknowledgement Slip. 1-click Print A4 Landscape, Download PDF, and WhatsApp Share.',
    },
    {
      name: '6. Stock & Batches',
      shortcut: 'Alt+I',
      options:
        'Filter tabs: All Items, Low Stock, Near Expiry (<=90 days), Expired. Search by Product, Company, Batch, HSN, or Rack. Expand any product to view every batch (Purchased Qty, Free Qty, Closing Stock = Purchased + Free, Pur. Rate, PTR, MRP, PTR Value). Add Medicine, Modify Medicine, +Batch (opening/manual batch), or Delete.',
    },
    {
      name: '7. Stock & Sales History',
      shortcut: 'Alt+H',
      options:
        'Custom From Date & To Date picker, Full Month (1st to End) selector, Today / Last 7 Days / This Month / Last Month presets, and Product filter. Two views: (1) Product-wise Statement (Product Name, Opening Stock, Inward, Total Sales Rs., Billed Sale + Free, Closing Stock) and (2) Daily Stock, Sales & Closing (day-by-day history with expandable daily product lines). Download Statement PDF, Download Daily PDF, and Export CSV.',
    },
    {
      name: '8. Parties & Ledger',
      shortcut: 'Alt+L',
      options:
        'Tabs: All, Customers, Suppliers + Add Party (Name, Type, GSTIN, DL No, Phone, Address, Opening Balance). Click any party to view complete ledger (Opening Balance, Bills, Receipts/Payments, Current Balance) and record Receipt (cash/UPI collected from customer) or Payment (paid to supplier) vouchers.',
    },
    {
      name: '9. GST & Reports',
      shortcut: 'Alt+G',
      options:
        'Six inner menus: (1) Stock Inward (Supplier Bills Input GST), (2) Customer Bills (Stock Outward Output GST), (3) Monthly GST & ITC Comparison (monthly & till-date Output minus Supplier ITC), (4) Auditor GST Filing Statement (Monthly/Custom PDF & CSV for your CA covering GSTR-3B, Slabs, B2B, B2C, Credit Notes, GSTR-2B & HSN Table 12), (5) HSN Tax Summary, (6) Stock Valuation (Purchase Cost, PTR, MRP).',
    },
    {
      name: '10. Drive Sync & .HTML',
      shortcut: 'Alt+S',
      options:
        'Google Sign-In & Two-Way Smart Sync between Windows Laptop and Android Tablet; Export/Import JSON Backup; Download Offline .HTML portable app; Download PDF Guidebook; Company Invoice & Licence Profile Editor (Name, DL 20B/21B, GSTIN, Address, Bank, UPI ID, Custom QR Upload, Terms); Start Fresh (Empty Ledger) / Restore Sample Data.',
    },
  ];

  for (const m of menus) {
    ensureSpace(18);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(203, 213, 225);
    const optLines = doc.splitTextToSize(m.options, usableW - 8) as string[];
    const cardH = 8 + optLines.length * 3.9 + 2;
    ensureSpace(cardH + 2);

    doc.roundedRect(margin, y, usableW, cardH, 1.2, 1.2, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.8);
    doc.setTextColor(11, 42, 99);
    doc.text(m.name, margin + 3.5, y + 5.2);

    doc.setFont('courier', 'bold');
    doc.setFontSize(7.8);
    doc.setTextColor(23, 150, 66);
    doc.text(m.shortcut, pageWidth - margin - 3.5, y + 5.2, { align: 'right' });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(51, 65, 85);
    let cy = y + 9.5;
    for (const l of optLines) {
      doc.text(l, margin + 3.5, cy);
      cy += 3.9;
    }
    y += cardH + 2.5;
  }

  // ==================== 3. KEY FEATURES & WHAT EACH FEATURE IS USEFUL FOR ====================
  addSectionHeader(
    '3',
    'Key Features & Why Each Feature Matters for Your Business',
    'How each built-in capability saves time, prevents loss, and simplifies GST compliance'
  );

  addBullet(
    'Batch, Expiry & Rack Management',
    'Tracks multiple batches of the same medicine with separate Expiry dates, Pur. Rate, PTR, and MRP. Useful to ensure old batches sell first and expired stock never goes to customers.'
  );
  addBullet(
    'Purchased + Free Scheme Accounting',
    'Records Free Qty alongside Purchased/Billed Qty (e.g., 10 + 1 Free). Total Closing Stock combines both cleanly so inventory counts never mismatch physical shelf stock.'
  );
  addBullet(
    'Auto Intra-State (CGST+SGST) vs Inter-State (IGST)',
    'Compares your company State Code (33 - Tamil Nadu) with the party GSTIN state code automatically. Useful to prevent wrong tax head billing.'
  );
  addBullet(
    'Auto HSN & Auto PTR Calculator',
    'Suggests standard pharma HSN codes (30049099, etc.) & GST % slabs and calculates PTR automatically from MRP and your margin percentage during purchase entry.'
  );
  addBullet(
    'Tearable Payment Acknowledgement Slip + Dynamic UPI QR',
    'Every A4 invoice prints a right-side tearable slip with Invoice No, Date, Party, Grand Total, Balance, Payment Collection Details, and Receiver Sign. Dynamic UPI QR pre-fills the exact bill amount for instant GPay/PhonePe collection.'
  );
  addBullet(
    'Low Stock Alert & 1-Tap WhatsApp Reorder',
    'Highlights medicines below Per-Item Min Stock or a Custom Threshold (25/50/100/150/200) and generates a formatted WhatsApp supplier order message or 1-click Purchase Reorder.'
  );
  addBullet(
    'Custom Date Stock, Sales & Closing History (PDF)',
    'Shows historical Opening Stock, Inward, Total Sales (Rs.), Billed Sale + Free, and Closing Stock for any From Date to To Date—plus daily history—helpful for stock audits and monthly closing checks.'
  );
  addBullet(
    'Auditor GST Filing Statement (PDF)',
    'Combines GSTR-3B net tax payable (after deducting supplier Input ITC and prior months ITC credit), 0/5/12/18/28% slab totals, GSTR-1 B2B & B2C registers, GSTR-2B purchase bills, and HSN Table 12 into one PDF you can email or hand directly to your auditor.'
  );
  addBullet(
    'Dark Mode / Light Mode & Two-Way Device Sync',
    'Switch comfortably between Light Mode and Dark Mode in Command Center (while keeping A4 invoices crisp white), and sync seamlessly between your Windows Laptop and Android Tablet using Google Drive or Offline .HTML.'
  );

  // ==================== 4. STEP-BY-STEP GUIDE: FIRST SETUP & DAILY ROUTINE ====================
  addSectionHeader(
    '4',
    'Step-by-Step Guide: First Setup & Daily Routine Work',
    'What to do from Day 1 and the exact daily morning-to-evening routine'
  );

  addSubHeading('Part A: One-Time First Setup (Before Your First Real Bill)');
  addBullet(
    'Step 1 — Verify Company Profile & QR (Alt+S)',
    'Go to "Drive Sync & .HTML". Verify Company Name, Drug Licences (20B & 21B), GSTIN, Address, Phone, Email, Bank Account No., IFSC, UPI ID, and Payment QR image. Click "Save Profile".'
  );
  addBullet(
    'Step 2 — Add Suppliers & Customers (Alt+L)',
    'Go to "Parties & Ledger" -> Click "Add Party". Enter Supplier firms (Type: Supplier) and Retail Medical Shops / Clinics (Type: Customer) with their GSTIN, DL No., Phone, Address, and any previous Opening Balance.'
  );
  addBullet(
    'Step 3 — Enter Opening Stock or First Purchase Bill',
    'If you already have shelf stock, add products + opening batches in "Stock & Batches" (Alt+I). Whenever new stock arrives with a supplier tax bill, record it in "Purchase Entry" (Alt+P) so both stock AND Input GST ITC are recorded.'
  );

  addSubHeading('Part B: Daily Routine Workflow (Easy Every-Day Checklist)');
  addBullet(
    '1. Morning Check (Command Center · Alt+D)',
    'Check "Low Stock Alert" and "Expiry Watchlist (<=90 Days)". Use "WhatsApp Reorder List" or "Reorder+" to order short items from stockists.'
  );
  addBullet(
    '2. When Stock Arrives from Supplier (Purchase Entry · Alt+P)',
    'Open "Purchase Entry", select the Supplier, enter Supplier Bill No & Bill Date, add each medicine with Batch, Expiry, Qty + Free, Pur. Rate, PTR, MRP, and GST %. Click "Save Purchase Bill". Stock is immediately ready for sale.'
  );
  addBullet(
    '3. When Customer Orders Medicines (Sale Bill POS · Alt+N)',
    'Open "Sale Bill (POS)", select Customer, Bill Type (Tax Invoice / Retail Bill), and Payment Mode (Credit / Cash / UPI). Pick each medicine & batch, enter Sale Qty + Free Qty, verify Rate & Discount %, and click "Save & Print Invoice".'
  );
  addBullet(
    '4. Print / Share Invoice (A4 Invoice View · Alt+A)',
    'Print the A4 Horizontal GST Invoice (with right-side Tearable Acknowledgement Slip) or click "Download PDF" / "Share on WhatsApp" to send directly to the customer.'
  );
  addBullet(
    '5. When Collecting Dues or Paying Suppliers (Parties & Ledger · Alt+L)',
    'Select the party in "Parties & Ledger" and click "Record Receipt" (for customer payment received) or "Record Payment" (for supplier payment made) with Cash/UPI/NEFT details so outstanding balances stay accurate.'
  );
  addBullet(
    '6. Day-End / Month-End Closing & Backup (Alt+H, Alt+G, Alt+S)',
    'Check daily closing stock & sales in "Stock & Sales History" (Alt+H), download your monthly "Auditor GST Filing Statement PDF" in "GST & Reports" (Alt+G), and run Google Drive Sync or Backup CSV/PDF in "Drive Sync & .HTML" (Alt+S).'
  );

  // ==================== 5. COMPLETE WORKED EXAMPLE ====================
  addSectionHeader(
    '5',
    'Complete Worked Example: Supplier Purchase Bill -> Customer Sale Bill',
    'Follow this exact real-world example from receiving supplier goods to billing a customer & checking GST'
  );

  addCalloutBox(
    'SCENARIO: Supplier Bill Received -> Stock Added -> Customer Billed -> GST Offset Calculated',
    [
      'Suppose on 01-11-2026 you receive a purchase bill from CAUVERY PHARMA DISTRIBUTORS (GSTIN: 33AADCC9921L1Z5, Tamil Nadu) for DOLO 650MG TAB (1x15 Tab, HSN 30049099, GST 12%).',
      'Bill No: CPD/1045  |  Batch: DL2801  |  Expiry: 08/2028  |  Qty: 100 + 10 Free  |  Pur. Rate: Rs. 20.00  |  PTR: Rs. 24.00  |  MRP: Rs. 33.75.',
    ],
    [239, 246, 255],
    [147, 197, 253],
    [11, 42, 99]
  );

  addSubHeading('Example Step 1: Enter the Supplier Bill in Purchase Entry (Alt+P)');
  addBullet(
    'Select Supplier & Bill Details',
    'Go to "Purchase Entry" (Alt+P) -> Select "CAUVERY PHARMA DISTRIBUTORS", enter Supplier Bill No "CPD/1045", Date "01-11-2026", Mode "Credit".'
  );
  addBullet(
    'Add Medicine Line (or click + New Medicine if first time)',
    'Pick "DOLO 650MG TAB", Batch "DL2801", Expiry "2028-08", Qty "100", Free Qty "10", Pur. Rate "20.00", PTR "24.00", MRP "33.75", GST "12%". Click "Add Line".'
  );
  addBullet(
    'Verify Totals & Save',
    'Taxable = 100 x 20.00 = Rs. 2,000.00 | CGST (6%) = Rs. 120.00 | SGST (6%) = Rs. 120.00 | Total Input GST Paid = Rs. 240.00 | Bill Total = Rs. 2,240.00. Click "Save Purchase Bill".'
  );
  addBullet(
    'Automatic Result in Inventory',
    'Go to "Stock & Batches" (Alt+I): DOLO 650MG TAB Batch DL2801 now shows 100 Pur + 10 Free = 110 Closing Stock.'
  );

  addSubHeading('Example Step 2: Make Customer Sale Bill in Sale Bill (POS) (Alt+N)');
  addBullet(
    'Select Customer & Payment Terms',
    'Suppose on 02-11-2026, customer "SRI MURUGAN MEDICALS" (GSTIN: 33AAHFM4821K1Z4) orders 20 strips + 2 Free. Open "Sale Bill (POS)" (Alt+N), pick Customer, Date "02-11-2026", Bill Type "Tax Invoice", Mode "Credit".'
  );
  addBullet(
    'Pick Medicine & Batch',
    'Select "DOLO 650MG TAB", choose Batch "DL2801 (Stock: 110)". Enter Sale Qty "20", Free Qty "2", Rate (PTR) "24.00", Discount "2%", GST "12%". Click "Add to Bill".'
  );
  addBullet(
    'Automatic Invoice Calculation',
    'Sub Total = 20 x 24.00 = Rs. 480.00 | Less 2% Disc = Rs. 9.60 | Taxable = Rs. 470.40 | CGST (6%) = Rs. 28.22 | SGST (6%) = Rs. 28.22 | Total Tax = Rs. 56.44 | Grand Total = Rs. 527.00 (after Round-Off +0.16). Click "Save & Print Invoice".'
  );
  addBullet(
    'Automatic Stock & GST Update',
    'Closing Stock in "Stock & Batches" automatically drops from 110 to 88 units (110 - 20 Billed - 2 Free = 88). In "GST & Reports": Output GST = Rs. 56.44 minus Supplier Input ITC Paid = Rs. 240.00 leaves Rs. 183.56 Excess ITC Credit!'
  );

  // ==================== 6. HOW TO VIEW & DOWNLOAD INVOICES AND STATEMENTS ====================
  addSectionHeader(
    '6',
    'How to View, Print & Download Invoices and Statements',
    'Exact steps for A4 GST Invoices, Stock/Sales/Closing History PDF, and Auditor GST Statement PDF'
  );

  addSubHeading('A. View, Print & Download Customer / Supplier Invoices');
  addBullet(
    'Option 1 — A4 Invoice View (Alt+A)',
    'Open "A4 Invoice View" from the sidebar. Filter by Customer, Month, or search by Invoice No to view the exact full-size A4 Landscape invoice with the Tearable Acknowledgement Slip on the right. Click "Print A4 Landscape", "Download PDF", or "Share on WhatsApp".'
  );
  addBullet(
    'Option 2 — Invoices & Bills Register (Alt+V)',
    'Open "Invoices & Bills" to browse all Customer Sales or Supplier Purchases grouped "Party-wise" or "Date-wise". Filter by date range, click any bill to inspect items, or click "PDF" / "Print" on any row.'
  );

  addSubHeading('B. View & Download Stock, Sales & Closing Statement (Alt+H)');
  addBullet(
    'Choose Date Range',
    'Open "Stock & Sales History" (Alt+H). Set any custom "From Date" and "To Date" (or choose a month in "Full Month (1st-End)" for 1st to 30th/31st).'
  );
  addBullet(
    'Inspect Product-wise & Daily History',
    'View "Product-wise Statement" (Product Name, Opening Stock, Inward, Total Sales Rs., Billed Sale + Free, Closing Stock) or switch to "Daily Stock, Sales & Closing" to inspect every day from From Date to To Date (click any active day to expand product-level movement).'
  );
  addBullet(
    'Download PDF or CSV',
    'Click "Download Statement PDF" (for product-wise + optional daily table), "Download Daily PDF" (for day-by-day history), or "Export CSV" for Excel.'
  );

  addSubHeading('C. View & Download Monthly GST Statement for Your Auditor (Alt+G)');
  addBullet(
    'Open Auditor GST Filing Statement',
    'Go to "GST & Reports" (Alt+G) and click tab "4. Auditor GST Filing Statement (PDF)". Choose the Filing Month (or Custom Date Range).'
  );
  addBullet(
    'Review & Download for Your CA / Auditor',
    'Review Section 1 (GSTR-3B Net Tax Computation & Carried-Forward ITC), Section 2 (0/5/12/18/28% Slabs), Section 3 (GSTR-1 B2B Invoices), Section 4 (B2C Summary & Credit Notes), Section 5 (Purchase ITC Register for GSTR-2B), and Section 6 (HSN Table 12). Click "Download Auditor GST Filing PDF" or "Auditor CSV" and send it directly to your auditor.'
  );

  // ==================== 7. KEYBOARD SHORTCUTS & BEST PRACTICES ====================
  addSectionHeader(
    '7',
    'Quick Keyboard Shortcuts & Best Practices ("Use It Wisely")',
    'Speed up Windows desktop billing and keep your accounting data 100% safe'
  );

  // Shortcuts mini-table
  ensureSpace(34);
  doc.setFillColor(241, 245, 249);
  doc.setDrawColor(148, 163, 184);
  doc.rect(margin, y, usableW, 6.5, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(15, 23, 42);
  doc.text('Shortcut', margin + 3, y + 4.4);
  doc.text('Opens Menu', margin + 28, y + 4.4);
  doc.text('Shortcut', margin + 96, y + 4.4);
  doc.text('Opens Menu', margin + 121, y + 4.4);
  y += 6.5;

  const scPairs: Array<[string, string, string, string]> = [
    ['Alt + D', 'Command Center', 'Alt + I', 'Stock & Batches'],
    ['Alt + N', 'Sale Bill (POS)', 'Alt + H', 'Stock & Sales History'],
    ['Alt + P', 'Purchase Entry', 'Alt + L', 'Parties & Ledger'],
    ['Alt + V', 'Invoices & Bills', 'Alt + G', 'GST & Reports'],
    ['Alt + A', 'A4 Invoice View', 'Alt + S', 'Drive Sync & .HTML'],
  ];

  doc.setFontSize(8);
  for (const [k1, v1, k2, v2] of scPairs) {
    ensureSpace(6);
    doc.setDrawColor(226, 232, 240);
    doc.rect(margin, y, usableW, 5.5, 'D');
    doc.setFont('courier', 'bold');
    doc.setTextColor(11, 42, 99);
    doc.text(k1, margin + 3, y + 3.9);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(30, 41, 59);
    doc.text(v1, margin + 28, y + 3.9);

    doc.setFont('courier', 'bold');
    doc.setTextColor(11, 42, 99);
    doc.text(k2, margin + 96, y + 3.9);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(30, 41, 59);
    doc.text(v2, margin + 121, y + 3.9);
    y += 5.5;
  }
  y += 5;

  addBullet(
    'Always Record Purchases Before Selling',
    'Entering supplier bills in Purchase Entry first ensures accurate batch numbers, expiry dates, purchase rates (for profit tracking), and eligible Input ITC deduction against your GST payable.'
  );
  addBullet(
    'Use Credit Notes Instead of Deleting Filed Invoices',
    'If a customer returns medicines after you have printed or reported the bill, create a "Credit Note" in Sale Bill (POS) so stock returns cleanly and GST liability adjusts automatically.'
  );
  addBullet(
    'Sync or Back Up Regularly',
    'Use Google Drive Sync (or click Backup PDF / Backup CSV / Export JSON in Drive Sync & .HTML) at the end of every week so your business ledger stays safe even if a device is changed or formatted.'
  );

  // Page numbers footer on every page
  const totalPages = doc.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    doc.setDrawColor(226, 232, 240);
    doc.line(margin, pageHeight - 11, pageWidth - margin, pageHeight - 11);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `${companyName} ERP — Official Operations & Billing Guidebook`,
      margin,
      pageHeight - 6.5
    );
    doc.text(`Page ${i} of ${totalPages}`, pageWidth - margin, pageHeight - 6.5, {
      align: 'right',
    });
  }

  doc.save('Karan_Life_Care_ERP_User_Guidebook.pdf');
}
