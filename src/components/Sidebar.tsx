import React from 'react';
import {
  BarChart3,
  ClipboardList,
  CloudCog,
  FilePlus2,
  LayoutDashboard,
  Package,
  PackageX,
  Printer,
  Receipt,
  ShoppingCart,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { CompanyProfile, ViewId } from '../types/erp';

interface SidebarProps {
  activeView: ViewId;
  onSelectView: (view: ViewId) => void;
  company: CompanyProfile;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const NAV_ITEMS: Array<{
  id: ViewId;
  label: string;
  shortcut: string;
  icon: React.FC<{ className?: string }>;
}> = [
  { id: 'dashboard', label: 'Command Center', shortcut: 'Alt+D', icon: LayoutDashboard },
  { id: 'billing', label: 'Sale Bill (POS)', shortcut: 'Alt+N', icon: FilePlus2 },
  { id: 'purchase', label: 'Purchase Entry', shortcut: 'Alt+P', icon: ShoppingCart },
  { id: 'invoices', label: 'Invoices & Bills', shortcut: 'Alt+V', icon: Receipt },
  { id: 'invoice-sheet', label: 'A4 Invoice View', shortcut: 'Alt+A', icon: Printer },
  { id: 'inventory', label: 'Stock & Batches', shortcut: 'Alt+I', icon: Package },
  { id: 'expiry-damaged', label: 'Expiry / Damaged Goods', shortcut: 'Alt+E', icon: PackageX },
  { id: 'stock-statement', label: 'Stock & Sales History', shortcut: 'Alt+H', icon: ClipboardList },
  { id: 'parties', label: 'Parties & Ledger', shortcut: 'Alt+L', icon: Users },
  { id: 'payables-receivables', label: 'Payables & Receivables', shortcut: 'Alt+R', icon: Wallet },
  { id: 'reports', label: 'GST & Reports', shortcut: 'Alt+G', icon: BarChart3 },
  { id: 'sync', label: 'Drive Sync & .HTML', shortcut: 'Alt+S', icon: CloudCog },
];

export const Sidebar: React.FC<SidebarProps> = ({
  activeView,
  onSelectView,
  company,
  mobileOpen,
  onCloseMobile,
}) => {
  const handleSelect = (id: ViewId) => {
    onSelectView(id);
    onCloseMobile();
  };

  const sidebarBody = (
    <div className="flex h-full flex-col bg-[#0B2A63] text-slate-100">
      {/* Brand Lockup */}
      <div className="keep-light border-b border-white/10 bg-white px-4 py-3.5">
        <div className="flex items-center justify-between gap-2">
          <img
            src="/assets/aistudio/Karan_Life_Care_Logo_6902ece0.png"
            alt="Karan Life Care"
            referrerPolicy="no-referrer"
            className="h-11 w-auto max-w-[190px] object-contain"
          />
          <button
            type="button"
            onClick={onCloseMobile}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 lg:hidden"
            aria-label="Close navigation"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="mt-2 h-0.5 w-full bg-[#F4AE1A]" />
      </div>

      {/* Primary Navigation */}
      <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4" aria-label="Primary">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleSelect(item.id)}
              className={`flex min-h-[44px] w-full items-center justify-between gap-2 rounded-lg px-3 py-2.5 text-left text-sm font-medium transition-colors whitespace-nowrap ${
                active
                  ? 'bg-white text-[#0B2A63] shadow-sm'
                  : 'text-slate-200 hover:bg-white/10 hover:text-white'
              }`}
            >
              <span className="flex items-center gap-2.5 truncate">
                <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-[#179642]' : 'text-slate-300'}`} />
                <span className="truncate">{item.label}</span>
              </span>
              <span
                className={`font-mono text-[11px] tabular-nums shrink-0 ${
                  active ? 'text-slate-500' : 'text-slate-400'
                }`}
              >
                {item.shortcut}
              </span>
            </button>
          );
        })}
      </nav>

      {/* Company Licence Summary */}
      <div className="border-t border-white/15 px-4 py-3.5 text-xs text-slate-300 space-y-1">
        <div className="font-semibold text-white truncate">{company.name}</div>
        <div className="font-mono text-[11px] text-slate-300 tabular-nums">
          GSTIN: {company.gstin}
        </div>
        <div className="font-mono text-[11px] text-slate-400 tabular-nums">
          DL: {company.dlNo1}
        </div>
        <div className="font-mono text-[11px] text-slate-400 tabular-nums">
          DL: {company.dlNo2}
        </div>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Fixed Sidebar */}
      <aside className="no-print hidden w-64 shrink-0 border-r border-slate-200 dark:border-slate-800 lg:block">
        {sidebarBody}
      </aside>

      {/* Tablet / Mobile Drawer */}
      {mobileOpen && (
        <div className="no-print fixed inset-0 z-40 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/50"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-72 max-w-[85vw] shrink-0 shadow-xl">
            {sidebarBody}
          </aside>
        </div>
      )}
    </>
  );
};
