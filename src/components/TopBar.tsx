import React, { useState } from 'react';
import { Cloud, CloudOff, Download, Menu, Moon, Plus, Sun, Wifi, WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { AppTheme } from '../hooks/useTheme';
import { ViewId } from '../types/erp';

interface TopBarProps {
  activeView: ViewId;
  companyName: string;
  isGoogleConnected: boolean;
  lastSyncedAt: string | null;
  theme: AppTheme;
  onToggleTheme: () => void;
  onOpenMobileNav: () => void;
  onNewSaleBill: () => void;
  onOpenSync: () => void;
}

const VIEW_TITLES: Record<ViewId, string> = {
  dashboard: 'Command Center',
  billing: 'Sale Bill & GST Invoicing',
  purchase: 'Purchase Entry & Stock Inward',
  invoices: 'Invoices & Bills (Partywise & Date-wise)',
  'invoice-sheet': 'A4 Printable Invoice Sheet Viewer',
  inventory: 'Inventory & Batch Master',
  'expiry-damaged': 'Expiry / Damaged Goods',
  'stock-statement': 'Stock, Sales & Closing Statement',
  parties: 'Parties & Ledger',
  'payables-receivables': 'Payables & Receivables',
  reports: 'GST Returns, ITC Comparison & Valuation',
  sync: 'Google Drive Sync & Portable .HTML',
};

export const TopBar: React.FC<TopBarProps> = ({
  activeView,
  companyName,
  isGoogleConnected,
  lastSyncedAt,
  theme,
  onToggleTheme,
  onOpenMobileNav,
  onNewSaleBill,
  onOpenSync,
}) => {
  const isOnline = useOnlineStatus();
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  return (
    <>
      <header className="no-print sticky top-0 z-30 flex items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900 sm:px-6">
        {/* Left Zone: Breadcrumb */}
        <div className="flex min-w-0 items-center gap-3">
          <button
            type="button"
            onClick={onOpenMobileNav}
            className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 lg:hidden"
            aria-label="Open menu"
          >
            <Menu className="h-5 w-5" />
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <span className="truncate font-medium text-[#0B2A63]">{companyName}</span>
              <span aria-hidden="true">/</span>
              <span className="truncate">{VIEW_TITLES[activeView]}</span>
            </div>
            <h1 className="truncate text-base font-bold tracking-tight text-slate-900 sm:text-lg">
              {VIEW_TITLES[activeView]}
            </h1>
          </div>
        </div>

        {/* Right Zone: Real Connectivity + Install + Primary Action */}
        <div className="flex shrink-0 items-center gap-2.5">
          <button
            type="button"
            onClick={onOpenSync}
            className="hidden sm:inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap shrink-0"
            title={lastSyncedAt ? `Last synced: ${new Date(lastSyncedAt).toLocaleString()}` : 'Configure Google Drive Sync'}
          >
            {isOnline ? (
              <Wifi className="h-3.5 w-3.5 text-[#179642]" />
            ) : (
              <WifiOff className="h-3.5 w-3.5 text-amber-600" />
            )}
            <span>{isOnline ? 'Online' : 'Offline Mode'}</span>
            <span aria-hidden="true" className="text-slate-300">·</span>
            {isGoogleConnected ? (
              <Cloud className="h-3.5 w-3.5 text-[#0B2A63]" />
            ) : (
              <CloudOff className="h-3.5 w-3.5 text-slate-400" />
            )}
            <span>{isGoogleConnected ? 'Drive Ready' : 'Drive Sync'}</span>
          </button>

          <button
            type="button"
            onClick={onToggleTheme}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 whitespace-nowrap shrink-0"
            title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            aria-label={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
          >
            {theme === 'dark' ? (
              <Sun className="h-4 w-4 text-amber-400" />
            ) : (
              <Moon className="h-4 w-4 text-[#0B2A63]" />
            )}
            <span className="hidden md:inline">{theme === 'dark' ? 'Light' : 'Dark'}</span>
          </button>

          {!isInstalled && isInstallable && (
            <button
              type="button"
              onClick={install}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#179642] bg-[#179642]/10 px-3 py-2 text-xs font-semibold text-[#179642] hover:bg-[#179642]/15 whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Install App</span>
            </button>
          )}

          {!isInstalled && !isInstallable && isIOS && (
            <button
              type="button"
              onClick={() => setShowIOSGuide(true)}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Install</span>
            </button>
          )}

          <button
            type="button"
            onClick={onNewSaleBill}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#0B2A63] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#08204c] whitespace-nowrap shrink-0 sm:text-sm"
          >
            <Plus className="h-4 w-4" />
            <span>New Sale Bill</span>
          </button>
        </div>
      </header>

      {showIOSGuide && (
        <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <h3 className="text-base font-bold text-slate-900">Install on iPad / iPhone</h3>
            <p className="mt-2 text-sm text-slate-600">
              1. Tap the <strong>Share</strong> button in your browser toolbar.
              <br />
              2. Scroll down and tap <strong>Add to Home Screen</strong> for full offline use.
            </p>
            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="mt-4 w-full rounded-lg bg-[#0B2A63] py-2.5 text-sm font-medium text-white"
            >
              Close
            </button>
          </div>
        </div>
      )}
    </>
  );
};
