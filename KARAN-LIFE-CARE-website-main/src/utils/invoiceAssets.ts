import QRCode from 'qrcode';
import { CompanyProfile } from '../types/erp';
import { buildUpiPaymentString } from './formatters';

export const KARAN_LOGO_PATH = '/assets/aistudio/Karan_Life_Care_Logo_6902ece0.png';
export const KARAN_DEFAULT_QR_PATH =
  '/assets/aistudio/WhatsApp_Image_2026-11-18_at_3.42.31_PM_1b8e9e47.jpeg';
export const KARAN_DEFAULT_UPI_ID = 'e.karansingh13472@okicici';
export const KARAN_QR_PAYEE_NAME = 'KARANSINGH E';

let cachedLogoDataUrl: string | null = null;
let cachedCroppedQrDataUrl: string | null = null;

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err);
    img.src = src;
  });
}

/**
 * Loads the Karan Life Care corporate logo banner as a crisp PNG DataURL for jsPDF.
 */
export async function loadKaranLogoDataUrl(): Promise<string> {
  if (cachedLogoDataUrl) return cachedLogoDataUrl;
  try {
    const img = await loadImageElement(KARAN_LOGO_PATH);
    const canvas = document.createElement('canvas');
    // Downscale proportionally for crisp PDF embedding without bloated file size
    const targetW = 900;
    const targetH = Math.round((img.naturalHeight / img.naturalWidth) * targetW) || 333;
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return '';
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(img, 0, 0, targetW, targetH);
    cachedLogoDataUrl = canvas.toDataURL('image/png');
    return cachedLogoDataUrl;
  } catch {
    return '';
  }
}

/**
 * Crops the exact 1:1 QR square (720x720 + quiet zone inside 1152x1600) from the user's
 * attached GPay QR screenshot so it renders sharp and scannable on invoices and PDFs.
 */
export async function loadCroppedDefaultQrDataUrl(): Promise<string> {
  if (cachedCroppedQrDataUrl) return cachedCroppedQrDataUrl;
  try {
    const img = await loadImageElement(KARAN_DEFAULT_QR_PATH);
    const size = 400;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return '';
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, size, size);
    // QR module box in 1152x1600 image is 720x720 at (216, 389); include 24px quiet zone around it
    ctx.drawImage(img, 192, 365, 768, 768, 0, 0, size, size);
    cachedCroppedQrDataUrl = canvas.toDataURL('image/png');
    return cachedCroppedQrDataUrl;
  } catch {
    return '';
  }
}

/**
 * Resolves the invoice Bank QR image:
 * 1) Custom QR uploaded in Company Settings (`company.bankQrDataUrl`), else
 * 2) User's attached Karan Life Care GPay QR (`e.karansingh13472@okicici`), else
 * 3) Generated UPI QR fallback.
 */
export async function resolveInvoiceQrDataUrl(
  company: CompanyProfile,
  grandTotal: number,
  invoiceNo: string
): Promise<string> {
  if (company.bankQrDataUrl) {
    return company.bankQrDataUrl;
  }
  const cropped = await loadCroppedDefaultQrDataUrl();
  if (cropped) {
    return cropped;
  }
  return QRCode.toDataURL(buildUpiPaymentString(company, grandTotal, invoiceNo), {
    width: 240,
    margin: 1,
    color: { dark: '#0B2A63', light: '#FFFFFF' },
  });
}
