import React, { useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  BookOpen,
  CheckCircle2,
  CloudDownload,
  CloudUpload,
  Download,
  FileCode2,
  FileText,
  LogOut,
  QrCode,
  RefreshCw,
  Trash2,
  Upload,
} from 'lucide-react';
import { createEmptyDatabase, createSampleDatabase } from '../data/defaultData';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import {
  DEFAULT_DRIVE_SYNC_EMAIL,
  getAccessToken,
  googleSignIn,
  isAllowedDriveUser,
  logout,
} from '../services/googleAuth';
import {
  deleteSyncFile,
  downloadSyncFile,
  DRIVE_SYNC_FILENAME,
  findSyncFile,
  uploadSyncFile,
} from '../services/googleDriveSync';
import { exportFullBackupPdf, exportFullCsvBundle } from '../services/pdfBackupExport';
import { downloadPortableHtmlErp } from '../services/portableHtmlExport';
import { downloadSoftwareGuidebookPdf } from '../services/userGuidePdfExport';
import { mergeErpDatabases, SyncMetadata } from '../services/storage';
import { CompanyProfile, ErpDatabase } from '../types/erp';
import { extractStateCodeFromGstin } from '../utils/formatters';
import {
  KARAN_DEFAULT_QR_PATH,
  KARAN_DEFAULT_UPI_ID,
  loadCroppedDefaultQrDataUrl,
} from '../utils/invoiceAssets';
import { ConfirmModal } from './ConfirmModal';

interface SyncAndBackupViewProps {
  db: ErpDatabase;
  user: User | null;
  hasToken: boolean;
  syncMeta: SyncMetadata;
  onAuthSuccess: (user: User, token: string) => void;
  onAuthCleared: () => void;
  onReplaceDatabase: (nextDb: ErpDatabase) => void;
  onUpdateSyncMeta: (meta: SyncMetadata) => void;
  onUpdateCompany: (company: CompanyProfile, deviceLabel: string) => void;
}

type PendingDriveAction =
  | { type: 'smart-sync' }
  | { type: 'push-overwrite' }
  | { type: 'pull-overwrite' }
  | { type: 'delete-cloud' }
  | { type: 'reset-empty' }
  | { type: 'reset-sample' }
  | null;

export const SyncAndBackupView: React.FC<SyncAndBackupViewProps> = ({
  db,
  user,
  hasToken,
  syncMeta,
  onAuthSuccess,
  onAuthCleared,
  onReplaceDatabase,
  onUpdateSyncMeta,
  onUpdateCompany,
}) => {
  const isOnline = useOnlineStatus();
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string>('');
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [pendingAction, setPendingAction] = useState<PendingDriveAction>(null);
  const [isExportingHtml, setIsExportingHtml] = useState(false);

  // Company profile editable form
  const [companyForm, setCompanyForm] = useState<CompanyProfile>(db.company);
  const [deviceLabel, setDeviceLabel] = useState<string>(db.deviceLabel);
  const [defaultQrPreview, setDefaultQrPreview] = useState<string>(KARAN_DEFAULT_QR_PATH);

  React.useEffect(() => {
    setCompanyForm(db.company);
    setDeviceLabel(db.deviceLabel);
  }, [db.company, db.deviceLabel]);

  React.useEffect(() => {
    let active = true;
    loadCroppedDefaultQrDataUrl()
      .then((url) => {
        if (active && url) setDefaultQrPreview(url);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const qrInputRef = useRef<HTMLInputElement | null>(null);

  const handleUploadQrImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === 'string') {
        setCompanyForm((prev) => ({ ...prev, bankQrDataUrl: reader.result as string }));
        setStatusMessage('Bank payment QR image attached. Click "Save Profile" to apply it to invoices.');
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleGoogleLogin = async () => {
    setErrorMessage('');
    setStatusMessage('');
    setIsLoggingIn(true);
    try {
      const res = await googleSignIn();
      onAuthSuccess(res.user, res.accessToken);
      setStatusMessage(`Signed in as ${res.user.email ?? res.user.displayName}. Ready to sync with Google Drive.`);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Google Sign-In failed or was cancelled.'
      );
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleSignOut = async () => {
    await logout();
    onAuthCleared();
    setStatusMessage('Signed out of Google Drive.');
  };

  const executePendingAction = async () => {
    const action = pendingAction;
    setPendingAction(null);
    if (!action) return;

    setErrorMessage('');
    setStatusMessage('');

    if (action.type === 'reset-empty') {
      onReplaceDatabase({
        ...createEmptyDatabase(),
        company: db.company,
        deviceLabel: db.deviceLabel,
      });
      setStatusMessage('Cleared all records. Ready for fresh Karan Life Care entries.');
      return;
    }

    if (action.type === 'reset-sample') {
      onReplaceDatabase(createSampleDatabase());
      setStatusMessage('Loaded Karan Life Care sample pharmacy catalog & bills.');
      return;
    }

    setIsSyncing(true);
    try {
      const runWithDriveToken = async (token: string) => {
        const existing = await findSyncFile(token);

        if (action.type === 'smart-sync') {
          let finalDb = db;
          if (existing) {
            const remoteDb = await downloadSyncFile(token, existing.id);
            finalDb = mergeErpDatabases(db, remoteDb);
            onReplaceDatabase(finalDb);
          }
          const uploaded = await uploadSyncFile(token, finalDb, existing?.id ?? null);
          const now = new Date().toISOString();
          onUpdateSyncMeta({
            lastSyncedAt: now,
            driveFileId: uploaded.id,
            lastSyncedByDevice: db.deviceLabel,
          });
          setStatusMessage(
            existing
              ? `Two-way merge complete! Synced ${finalDb.items.length} items, ${finalDb.sales.length} sale bills, and ${finalDb.parties.length} parties to ${DRIVE_SYNC_FILENAME}.`
              : `Created ${DRIVE_SYNC_FILENAME} in Google Drive with ${finalDb.items.length} items and ${finalDb.sales.length} sale bills.`
          );
        } else if (action.type === 'push-overwrite') {
          const uploaded = await uploadSyncFile(token, db, existing?.id ?? null);
          onUpdateSyncMeta({
            lastSyncedAt: new Date().toISOString(),
            driveFileId: uploaded.id,
            lastSyncedByDevice: db.deviceLabel,
          });
          setStatusMessage(`Uploaded local database to Google Drive (${DRIVE_SYNC_FILENAME}).`);
        } else if (action.type === 'pull-overwrite') {
          if (!existing) {
            throw new Error(`No ${DRIVE_SYNC_FILENAME} file found in your Google Drive yet.`);
          }
          const remoteDb = await downloadSyncFile(token, existing.id);
          onReplaceDatabase({ ...remoteDb, deviceLabel: db.deviceLabel });
          onUpdateSyncMeta({
            lastSyncedAt: new Date().toISOString(),
            driveFileId: existing.id,
            lastSyncedByDevice: remoteDb.deviceLabel,
          });
          setStatusMessage(
            `Downloaded ${DRIVE_SYNC_FILENAME} from Google Drive (${remoteDb.sales.length} invoices, ${remoteDb.items.length} items).`
          );
        } else if (action.type === 'delete-cloud') {
          if (existing) {
            await deleteSyncFile(token, existing.id);
          }
          onUpdateSyncMeta({
            lastSyncedAt: null,
            driveFileId: null,
            lastSyncedByDevice: null,
          });
          setStatusMessage(`Deleted ${DRIVE_SYNC_FILENAME} from Google Drive.`);
        }
      };

      let token = await getAccessToken();
      if (!token) {
        setErrorMessage(
          `Could not authorize ${DEFAULT_DRIVE_SYNC_EMAIL}. Please allow the Google popup once or click Sign Out and sign in again.`
        );
        return;
      }

      try {
        await runWithDriveToken(token);
      } catch (firstErr) {
        const msg = firstErr instanceof Error ? firstErr.message : '';
        if (msg.includes('(401)')) {
          token = await getAccessToken(true);
          if (!token) {
            throw new Error(
              `Google Drive token expired for ${DEFAULT_DRIVE_SYNC_EMAIL}. Please try syncing again.`
            );
          }
          await runWithDriveToken(token);
        } else {
          throw firstErr;
        }
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Google Drive sync error.');
    } finally {
      setIsSyncing(false);
    }
  };

  const handleDownloadPortableHtml = async () => {
    setIsExportingHtml(true);
    setErrorMessage('');
    try {
      await downloadPortableHtmlErp(db);
      setStatusMessage(
        'Downloaded standalone portable .html ERP file! Open it offline in Chrome/Edge on Windows or Android Tablet.'
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to generate portable .html file.');
    } finally {
      setIsExportingHtml(false);
    }
  };

  const handleExportJsonBackup = () => {
    const blob = new Blob([JSON.stringify(db, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Karan_Life_Care_Backup_${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setStatusMessage('Exported JSON backup file.');
  };

  const handleImportJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as ErpDatabase;
      if (!parsed || !parsed.company || !Array.isArray(parsed.items)) {
        throw new Error('Invalid Karan Life Care ERP backup JSON file.');
      }
      const merged = mergeErpDatabases(db, parsed);
      onReplaceDatabase(merged);
      setStatusMessage(
        `Merged imported JSON snapshot (${merged.sales.length} invoices, ${merged.items.length} products).`
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to import JSON file.');
    } finally {
      e.target.value = '';
    }
  };

  const handleSaveCompany = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanGstin = companyForm.gstin.trim().toUpperCase();
    const derivedState = /^\d{2}/.test(cleanGstin)
      ? extractStateCodeFromGstin(cleanGstin)
      : companyForm.stateCode;
    onUpdateCompany(
      {
        ...companyForm,
        gstin: cleanGstin,
        stateCode: derivedState,
        updatedAt: new Date().toISOString(),
      },
      deviceLabel.trim() || db.deviceLabel
    );
    setStatusMessage('Saved Karan Life Care company profile & device name.');
  };

  const getModalConfig = () => {
    switch (pendingAction?.type) {
      case 'smart-sync':
        return {
          title: 'Merge & Sync with Google Drive?',
          description: `This will read ${DRIVE_SYNC_FILENAME} from your Google Drive (if present), merge offline changes from both devices by latest timestamp, and update the cloud file.`,
          details: [
            `Local device (${db.deviceLabel}): ${db.items.length} products, ${db.sales.length} sale bills`,
            `Cloud file: ${DRIVE_SYNC_FILENAME}`,
          ],
          confirmLabel: 'Sync & Update Drive',
          tone: 'primary' as const,
        };
      case 'push-overwrite':
        return {
          title: 'Overwrite Google Drive File with Local Data?',
          description: `This will replace the contents of ${DRIVE_SYNC_FILENAME} in Google Drive with this device's current database.`,
          details: [
            `Overwrites cloud backup with ${db.items.length} products and ${db.sales.length} invoices`,
          ],
          confirmLabel: 'Overwrite Cloud File',
          tone: 'danger' as const,
        };
      case 'pull-overwrite':
        return {
          title: 'Replace Local Data from Google Drive?',
          description: `This will download ${DRIVE_SYNC_FILENAME} from Google Drive and replace all local offline records on this device.`,
          details: ['Any unsynced local edits on this device will be replaced.'],
          confirmLabel: 'Replace Local Data',
          tone: 'danger' as const,
        };
      case 'delete-cloud':
        return {
          title: `Warning: Delete ${DRIVE_SYNC_FILENAME} from Google Drive?`,
          description:
            'This action permanently deletes your shared cloud backup file from Google Drive. You will lose cloud history and other devices will no longer be able to pull or merge from it.',
          details: [
            `Cloud file to delete: ${DRIVE_SYNC_FILENAME} (cannot be undone from this app)`,
            'Any unsynced changes only stored in Google Drive will be permanently lost.',
            'Local records currently on this device will remain untouched.',
            'Recommended: Download a Backup PDF, CSV, or .JSON file before proceeding.',
          ],
          confirmLabel: 'Permanently Delete Cloud File',
          tone: 'danger' as const,
          requireConfirmText: 'DELETE CLOUD FILE',
        };
      case 'reset-empty':
        return {
          title: 'Clear Sample Data & Start Fresh?',
          description: 'This clears all sample medicines, invoices, and parties while keeping your Karan Life Care company details.',
          confirmLabel: 'Clear to Empty Ledger',
          tone: 'danger' as const,
        };
      case 'reset-sample':
        return {
          title: 'Load Sample Pharma Data?',
          description: 'This replaces the current local dataset with the sample Tamil Nadu pharma distributor catalog.',
          confirmLabel: 'Load Sample Data',
          tone: 'primary' as const,
        };
      default:
        return null;
    }
  };

  const modalCfg = getModalConfig();

  return (
    <div className="space-y-6">
      {(statusMessage || errorMessage) && (
        <div
          className={`rounded-xl border px-4 py-3 text-xs font-medium ${
            errorMessage
              ? 'border-red-200 bg-red-50 text-red-700'
              : 'border-emerald-200 bg-emerald-50 text-emerald-800'
          }`}
        >
          {errorMessage || statusMessage}
        </div>
      )}

      {/* Row 1: Google Drive Sync + Portable .HTML */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Google Drive Sync Card */}
        <div className="rounded-xl border border-slate-200 bg-white p-6 xl:col-span-7">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Google Drive Cloud Sync (Windows ↔ Android Tab)
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                Work offline on either device. Whenever connected, sign in with the common business account{' '}
                <strong className="font-mono text-[#0B2A63]">{DEFAULT_DRIVE_SYNC_EMAIL}</strong> to sync{' '}
                <span className="font-mono">{DRIVE_SYNC_FILENAME}</span>.
              </p>
            </div>
            {user && isAllowedDriveUser(user) && (
              <button
                type="button"
                onClick={handleSignOut}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>Sign Out</span>
              </button>
            )}
          </div>

          <div className="mt-4 space-y-4">
            {!(user && isAllowedDriveUser(user)) ? (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-5">
                <div className="text-sm font-semibold text-slate-900">
                  Single-Time Sign-In ({DEFAULT_DRIVE_SYNC_EMAIL})
                </div>
                <p className="mt-1 text-xs text-slate-600">
                  {isOnline
                    ? `Sign in once with ${DEFAULT_DRIVE_SYNC_EMAIL}. Only ${DEFAULT_DRIVE_SYNC_EMAIL} is permitted to sync with Google Drive — after signing in once, only the Sync buttons will appear whenever you open this page.`
                    : 'You are currently offline. Continue billing locally — connect to internet when ready to sync with Google Drive.'}
                </p>
                <div className="mt-4">
                  <button
                    type="button"
                    disabled={isLoggingIn || !isOnline}
                    onClick={handleGoogleLogin}
                    className="gsi-material-button"
                  >
                    <div className="gsi-material-button-content-wrapper">
                      <div className="gsi-material-button-icon">
                        <svg
                          version="1.1"
                          xmlns="http://www.w3.org/2000/svg"
                          viewBox="0 0 48 48"
                          style={{ display: 'block' }}
                        >
                          <path
                            fill="#EA4335"
                            d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                          />
                          <path
                            fill="#4285F4"
                            d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                          />
                          <path
                            fill="#FBBC05"
                            d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                          />
                          <path
                            fill="#34A853"
                            d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                          />
                          <path fill="none" d="M0 0h48v48H0z" />
                        </svg>
                      </div>
                      <span className="gsi-material-button-contents">
                        {isLoggingIn ? 'Connecting...' : 'Sign in with Google'}
                      </span>
                    </div>
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-xs">
                  <div className="flex items-center gap-2 text-emerald-900">
                    <CheckCircle2 className="h-4 w-4 text-[#179642]" />
                    <span>
                      Locked &amp; Connected to <strong>{DEFAULT_DRIVE_SYNC_EMAIL}</strong>
                    </span>
                  </div>
                  <div className="font-mono text-slate-600">
                    {syncMeta.lastSyncedAt
                      ? `Last Synced: ${new Date(syncMeta.lastSyncedAt).toLocaleString()}`
                      : hasToken
                      ? 'Ready to sync'
                      : 'Session ready (auto-renews on sync)'}
                  </div>
                </div>

                <div className="flex flex-wrap gap-2.5">
                  <button
                    type="button"
                    disabled={isSyncing || !isOnline}
                    onClick={() => setPendingAction({ type: 'smart-sync' })}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#0B2A63] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#08204c] disabled:opacity-60"
                  >
                    <RefreshCw className={`h-4 w-4 ${isSyncing ? 'animate-spin' : ''}`} />
                    <span>Smart Two-Way Sync (Recommended)</span>
                  </button>

                  <button
                    type="button"
                    disabled={isSyncing || !isOnline}
                    onClick={() => setPendingAction({ type: 'push-overwrite' })}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-60"
                  >
                    <CloudUpload className="h-4 w-4 text-[#0B2A63]" />
                    <span>Push Local → Drive</span>
                  </button>

                  <button
                    type="button"
                    disabled={isSyncing || !isOnline}
                    onClick={() => setPendingAction({ type: 'pull-overwrite' })}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-60"
                  >
                    <CloudDownload className="h-4 w-4 text-[#179642]" />
                    <span>Pull Drive → Local</span>
                  </button>

                  <button
                    type="button"
                    disabled={isSyncing || !isOnline}
                    onClick={() => setPendingAction({ type: 'delete-cloud' })}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3.5 py-2.5 text-xs font-semibold text-red-600 hover:bg-red-50 disabled:opacity-60"
                  >
                    <Trash2 className="h-4 w-4" />
                    <span>Delete Cloud File</span>
                  </button>
                </div>
              </div>
            )}

            <div className="border-t border-slate-200 pt-4 text-xs text-slate-500 space-y-1">
              <div>
                <strong>How Multi-Device Offline Sync Works:</strong>
              </div>
              <div>
                1. Install this app on both your <strong>Windows Laptop</strong> and <strong>Android Tab</strong> (using Chrome/Edge &quot;Install App&quot;). Both work 100% offline using local IndexedDB storage.
              </div>
              <div>
                2. When online, click <strong>Smart Two-Way Sync</strong> to merge offline bills, stock batches, and ledger vouchers from both devices cleanly into <span className="font-mono">{DRIVE_SYNC_FILENAME}</span>.
              </div>
            </div>
          </div>
        </div>

        {/* Portable .HTML & JSON Backup Card */}
        <div className="rounded-xl border border-slate-200 bg-white p-6 xl:col-span-5 space-y-5">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Standalone Portable .HTML File
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              Download a single self-contained <span className="font-mono">.html</span> file containing your Karan Life Care logo, visiting card details, live stock, parties, and an interactive offline GST billing &amp; print portal.
            </p>
            <button
              type="button"
              disabled={isExportingHtml}
              onClick={handleDownloadPortableHtml}
              className="mt-4 inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[#179642] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#137c36] disabled:opacity-60"
            >
              <FileCode2 className="h-4 w-4" />
              <span>
                {isExportingHtml
                  ? 'Building Portable .HTML...'
                  : 'Download Karan_Life_Care_ERP.html'}
              </span>
            </button>
          </div>

          <div className="border-t border-slate-200 pt-4">
            <div className="text-xs font-bold text-slate-800">
              Full Ledger Backup (PDF, CSV &amp; JSON)
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Download a full A4 PDF ledger backup, Excel-ready CSV tables, or import a <span className="font-mono">.json</span> snapshot from your portable <span className="font-mono">.html</span> file.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  exportFullBackupPdf(db);
                  setStatusMessage('Generated full ledger PDF backup.');
                }}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#0B2A63] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#08204c]"
              >
                <FileText className="h-4 w-4" />
                <span>Backup PDF</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  exportFullCsvBundle(db);
                  setStatusMessage('Exported 4 Excel CSV files (Sales, Stock, Purchases, Parties).');
                }}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Download className="h-4 w-4 text-[#179642]" />
                <span>Backup CSV</span>
              </button>
              <button
                type="button"
                onClick={handleExportJsonBackup}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Download className="h-4 w-4" />
                <span>Export .JSON</span>
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Upload className="h-4 w-4" />
                <span>Import .JSON</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                onChange={handleImportJson}
                className="hidden"
              />
            </div>
          </div>

          <div className="border-t border-slate-200 pt-4">
            <div className="text-xs font-bold text-slate-800">
              Complete Software Guidebook (PDF)
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Download the complete illustrated training manual covering every menu, keyboard shortcut, worked supplier-to-customer billing example, invoice downloads, and monthly GST auditor reporting.
            </p>
            <button
              type="button"
              onClick={() => {
                downloadSoftwareGuidebookPdf(db.company);
                setStatusMessage('Downloaded complete software PDF guidebook.');
              }}
              className="mt-2.5 inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-[#0B2A63]/30 bg-white px-4 py-2 text-xs font-semibold text-[#0B2A63] hover:bg-slate-50"
            >
              <BookOpen className="h-4 w-4 text-[#179642]" />
              <span>Download PDF User Guidebook</span>
            </button>
          </div>

          <div className="border-t border-slate-200 pt-4">
            <div className="text-xs font-bold text-slate-800">Dataset Utilities</div>
            <div className="mt-2.5 flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={() => setPendingAction({ type: 'reset-empty' })}
                className="min-h-[38px] rounded-lg border border-red-200 px-3 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50"
              >
                Start Fresh (Empty Ledger)
              </button>
              <button
                type="button"
                onClick={() => setPendingAction({ type: 'reset-sample' })}
                className="min-h-[38px] rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Restore Sample Pharma Data
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Row 2: Visiting Card & Company Profile Editor */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <div className="rounded-xl border border-slate-200 bg-white p-6 xl:col-span-5 space-y-4">
          <h3 className="text-sm font-bold text-slate-900">
            Brand Identity &amp; Visiting Card Reference
          </h3>
          <div className="overflow-hidden rounded-lg border border-slate-200 bg-slate-50 p-3">
            <img
              src="/assets/aistudio/Karan_Life_Care_Logo_6902ece0.png"
              alt="Karan Life Care Logo"
              referrerPolicy="no-referrer"
              className="mx-auto h-20 w-auto object-contain"
            />
          </div>
          <div className="overflow-hidden rounded-lg border border-slate-200">
            <img
              src="/assets/aistudio/WhatsApp_Image_2026-11-07_at_11.34.36_AM_364ee37a.jpeg"
              alt="Karan Life Care Visiting Card"
              referrerPolicy="no-referrer"
              className="w-full object-cover"
            />
          </div>
        </div>

        <form
          onSubmit={handleSaveCompany}
          className="rounded-xl border border-slate-200 bg-white p-6 xl:col-span-7"
        >
          <div className="mb-4 flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">
              Company Invoice &amp; Licence Details
            </h3>
            <button
              type="submit"
              className="min-h-[38px] rounded-lg bg-[#0B2A63] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#08204c]"
            >
              Save Profile
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                Company Name
              </label>
              <input
                type="text"
                value={companyForm.name}
                onChange={(e) => setCompanyForm({ ...companyForm, name: e.target.value })}
                className="min-h-[40px] w-full rounded-lg border border-slate-300 px-3 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                This Device Name (Sync Label)
              </label>
              <input
                type="text"
                value={deviceLabel}
                onChange={(e) => setDeviceLabel(e.target.value)}
                className="min-h-[40px] w-full rounded-lg border border-slate-300 px-3 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                Drug Licence No. 1 (20B)
              </label>
              <input
                type="text"
                value={companyForm.dlNo1}
                onChange={(e) => setCompanyForm({ ...companyForm, dlNo1: e.target.value })}
                className="min-h-[40px] w-full rounded-lg border border-slate-300 px-3 font-mono text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                Drug Licence No. 2 (21B)
              </label>
              <input
                type="text"
                value={companyForm.dlNo2}
                onChange={(e) => setCompanyForm({ ...companyForm, dlNo2: e.target.value })}
                className="min-h-[40px] w-full rounded-lg border border-slate-300 px-3 font-mono text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">GSTIN</label>
              <input
                type="text"
                value={companyForm.gstin}
                onChange={(e) => setCompanyForm({ ...companyForm, gstin: e.target.value })}
                className="min-h-[40px] w-full rounded-lg border border-slate-300 px-3 font-mono text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Contact</label>
              <input
                type="text"
                value={companyForm.phone}
                onChange={(e) => setCompanyForm({ ...companyForm, phone: e.target.value })}
                className="min-h-[40px] w-full rounded-lg border border-slate-300 px-3 font-mono text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Email</label>
              <input
                type="email"
                value={companyForm.email}
                onChange={(e) => setCompanyForm({ ...companyForm, email: e.target.value })}
                className="min-h-[40px] w-full rounded-lg border border-slate-300 px-3 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">UPI ID (for Invoices)</label>
              <input
                type="text"
                value={companyForm.upiId}
                onChange={(e) => setCompanyForm({ ...companyForm, upiId: e.target.value })}
                className="min-h-[40px] w-full rounded-lg border border-slate-300 px-3 font-mono text-sm"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                Registered Address
              </label>
              <input
                type="text"
                value={companyForm.address}
                onChange={(e) => setCompanyForm({ ...companyForm, address: e.target.value })}
                className="min-h-[40px] w-full rounded-lg border border-slate-300 px-3 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Bank Name</label>
              <input
                type="text"
                value={companyForm.bankName}
                onChange={(e) => setCompanyForm({ ...companyForm, bankName: e.target.value })}
                className="min-h-[40px] w-full rounded-lg border border-slate-300 px-3 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Account Number</label>
              <input
                type="text"
                value={companyForm.accountNo}
                onChange={(e) => setCompanyForm({ ...companyForm, accountNo: e.target.value })}
                className="min-h-[40px] w-full rounded-lg border border-slate-300 px-3 font-mono text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">IFSC Code</label>
              <input
                type="text"
                value={companyForm.ifsc}
                onChange={(e) => setCompanyForm({ ...companyForm, ifsc: e.target.value })}
                className="min-h-[40px] w-full rounded-lg border border-slate-300 px-3 font-mono text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                Bank Payment QR Image
              </label>
              <div className="flex flex-wrap items-center gap-3">
                <img
                  src={companyForm.bankQrDataUrl || defaultQrPreview}
                  alt="Active Bank UPI QR"
                  referrerPolicy="no-referrer"
                  className="h-14 w-14 shrink-0 rounded-lg border border-slate-200 bg-white object-contain p-0.5"
                />
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => qrInputRef.current?.click()}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <QrCode className="h-4 w-4 text-[#0B2A63]" />
                    <span>{companyForm.bankQrDataUrl ? 'Change QR Image' : 'Replace Bank QR'}</span>
                  </button>
                  {companyForm.bankQrDataUrl && (
                    <button
                      type="button"
                      onClick={() =>
                        setCompanyForm({ ...companyForm, bankQrDataUrl: undefined })
                      }
                      className="min-h-[40px] rounded-lg border border-red-200 px-2.5 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50"
                    >
                      Restore Default QR
                    </button>
                  )}
                  <input
                    ref={qrInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleUploadQrImage}
                    className="hidden"
                  />
                </div>
              </div>
              <p className="mt-1 text-[11px] text-slate-500">
                Active GPay / UPI QR ({companyForm.upiId || KARAN_DEFAULT_UPI_ID}) prints on every A4 invoice. Upload a new image anytime to replace it.
              </p>
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                Invoice Terms &amp; Conditions
              </label>
              <textarea
                rows={3}
                value={companyForm.terms}
                onChange={(e) => setCompanyForm({ ...companyForm, terms: e.target.value })}
                className="w-full rounded-lg border border-slate-300 p-3 text-xs"
              />
            </div>
          </div>
        </form>
      </div>

      <ConfirmModal
        open={Boolean(modalCfg)}
        title={modalCfg?.title ?? ''}
        description={modalCfg?.description ?? ''}
        details={modalCfg?.details}
        confirmLabel={modalCfg?.confirmLabel}
        tone={modalCfg?.tone}
        requireConfirmText={modalCfg?.requireConfirmText}
        onCancel={() => setPendingAction(null)}
        onConfirm={executePendingAction}
      />
    </div>
  );
};
