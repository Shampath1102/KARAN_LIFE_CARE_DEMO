export type ViewId =
  | 'dashboard'
  | 'billing'
  | 'purchase'
  | 'invoices'
  | 'invoice-sheet'
  | 'inventory'
  | 'expiry-damaged'
  | 'stock-statement'
  | 'parties'
  | 'payables-receivables'
  | 'reports'
  | 'sync';

export interface CompanyProfile {
  name: string;
  dlNo1: string;
  dlNo2: string;
  gstin: string;
  stateCode: string;
  address: string;
  phone: string;
  email: string;
  bankName: string;
  accountNo: string;
  ifsc: string;
  upiId: string;
  bankQrDataUrl?: string;
  terms: string;
  updatedAt: string;
}

export interface Batch {
  id: string;
  itemId: string;
  batchNo: string;
  expiry: string; // YYYY-MM format (e.g., "2027-08")
  qty: number; // available salable units
  freeQty: number; // available free scheme units
  mrp: number;
  ptr: number; // Price to Retailer (selling rate)
  pts: number; // Price to Stockist
  purchaseRate: number;
  updatedAt: string;
}

export interface Item {
  id: string;
  name: string;
  company: string; // Manufacturer e.g. Cipla, Sun Pharma
  packing: string; // e.g. 10x10 Tab, 100ml Syp
  hsn: string;
  gstRate: 0 | 5 | 12 | 18 | 28;
  rackLocation: string;
  minStock: number;
  batches: Batch[];
  updatedAt: string;
}

export type PartyType = 'customer' | 'supplier';
export type CustomerCategory = 'pharmacy' | 'doctor';

export interface Party {
  id: string;
  name: string;
  type: PartyType;
  customerCategory?: CustomerCategory;
  doctorRegNo?: string;
  gstin: string;
  dlNo: string;
  phone: string;
  address: string;
  stateCode: string; // "33" = Tamil Nadu
  creditLimit: number;
  openingBalance: number; // Positive = Receivable for customer / Payable for supplier
  updatedAt: string;
}

export interface InvoiceLine {
  id: string;
  itemId: string;
  itemName: string;
  packing: string;
  mfg?: string;
  division?: string;
  hsn: string;
  batchId: string;
  batchNo: string;
  expiry: string;
  mrp: number;
  qty: number;
  freeQty: number;
  rate: number;
  purchaseRate?: number;
  costTotal?: number;
  profitAmount?: number;
  discountPct: number;
  gstRate: number;
  taxableAmount: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  totalAmount: number;
}

export type BillType = 'tax-invoice' | 'retail-bill' | 'credit-note';
export type PaymentMode = 'Credit' | 'Cash' | 'UPI' | 'Bank / NEFT' | 'Cheque';
export type PaymentStatus = 'paid' | 'credit' | 'partial';

export interface SaleInvoice {
  id: string;
  invoiceNo: string;
  date: string; // YYYY-MM-DD
  billType: BillType;
  paymentMode: PaymentMode;
  partyId: string;
  partyName: string;
  partyGstin: string;
  partyDlNo: string;
  partyAddress: string;
  partyStateCode: string;
  partyPhone?: string;
  partyCustomerCategory?: CustomerCategory;
  partyDoctorRegNo?: string;
  isInterState: boolean;
  lines: InvoiceLine[];
  subTotal: number;
  totalDiscount: number;
  taxableTotal: number;
  cgstTotal: number;
  sgstTotal: number;
  igstTotal: number;
  roundOff: number;
  grandTotal: number;
  totalCost?: number;
  totalProfit?: number;
  paidAmount: number;
  paymentStatus?: PaymentStatus;
  lrNo?: string;
  lrDate?: string;
  cases?: string;
  transport?: string;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface PurchaseLine {
  id: string;
  itemId: string;
  itemName: string;
  packing: string;
  hsn: string;
  batchNo: string;
  expiry: string;
  qty: number;
  freeQty: number;
  purchaseRate: number;
  ptr: number;
  mrp: number;
  discountPct: number;
  gstRate: number;
  taxableAmount: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  totalAmount: number;
}

export interface PurchaseBill {
  id: string;
  entryNo: string;
  supplierBillNo: string;
  date: string;
  paymentMode: PaymentMode;
  partyId: string;
  partyName: string;
  partyGstin: string;
  isInterState: boolean;
  lines: PurchaseLine[];
  taxableTotal: number;
  cgstTotal: number;
  sgstTotal: number;
  igstTotal: number;
  roundOff: number;
  grandTotal: number;
  paidAmount: number;
  paymentStatus?: PaymentStatus;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export type VoucherType = 'receipt' | 'payment';

export interface LedgerVoucher {
  id: string;
  voucherNo: string;
  date: string;
  type: VoucherType;
  partyId: string;
  partyName: string;
  amount: number;
  mode: Exclude<PaymentMode, 'Credit'>;
  reference: string;
  notes: string;
  linkedBillId?: string;
  linkedBillNo?: string;
  linkedBillKind?: 'sale' | 'purchase';
  createdAt: string;
  updatedAt: string;
}

export type WriteOffReason = 'expired' | 'short-expiry' | 'damaged' | 'other';
export type WriteOffActionType = 'partial-qty' | 'delete-batch' | 'delete-product';

export interface StockWriteOff {
  id: string;
  refNo: string; // e.g., "WO/26-27/001"
  date: string; // YYYY-MM-DD
  actionType: WriteOffActionType;
  reason: WriteOffReason;
  itemId: string;
  itemName: string;
  company: string;
  packing: string;
  hsn: string;
  batchId: string;
  batchNo: string;
  expiry: string; // YYYY-MM
  prevQty: number;
  prevFreeQty: number;
  qtyWrittenOff: number;
  freeQtyWrittenOff: number;
  totalQtyWrittenOff: number;
  remainingQty: number;
  remainingFreeQty: number;
  purchaseRate: number;
  ptr: number;
  mrp: number;
  lossPurchaseValue: number;
  lossPtrValue: number;
  lossMrpValue: number;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface DeletedRecord {
  id: string;
  collection: 'items' | 'parties' | 'sales' | 'purchases' | 'vouchers' | 'writeOffs';
  deletedAt: string;
}

export interface LowStockConfig {
  mode: 'item-min' | 'custom';
  customThreshold: number;
  updatedAt: string;
}

export interface ErpDatabase {
  schemaVersion: number;
  lastModifiedAt: string;
  deviceLabel: string;
  company: CompanyProfile;
  lowStockConfig?: LowStockConfig;
  items: Item[];
  parties: Party[];
  sales: SaleInvoice[];
  purchases: PurchaseBill[];
  vouchers: LedgerVoucher[];
  writeOffs?: StockWriteOff[];
  deleted: DeletedRecord[];
}
