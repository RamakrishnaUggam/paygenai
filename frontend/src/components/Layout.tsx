import React from "react";
import {
  BarChart3,
  FilePlus2,
  LogIn,
  LogOut,
  MailCheck,
  Palette,
  ScanLine,
  ShieldCheck,
  Store,
} from "lucide-react";
import type { VendorProfile } from "../types";

export type NavTab =
  | "dashboard"
  | "create"
  | "ocr"
  | "designer"
  | "emails"
  | "vendor"
  | "approvals";

interface LayoutProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  alertCount: number;
  pendingVendorCount?: number;
  isOwner?: boolean;
  vendorProfile: VendorProfile | null;
  userEmail?: string | null;
  userName?: string | null;
  isAuthenticated: boolean;
  onLogout: () => Promise<void>;
  onOpenAuth: () => void;
  children: React.ReactNode;
}

const BASE_NAV_ITEMS: { id: NavTab; label: string; icon: React.ReactNode; ownerOnly?: boolean }[] = [
  { id: "dashboard", label: "Dashboard", icon: <BarChart3 className="h-4 w-4" /> },
  { id: "create", label: "Create Receipt", icon: <FilePlus2 className="h-4 w-4" /> },
  { id: "ocr", label: "Smart Receipt Scanner", icon: <ScanLine className="h-4 w-4" /> },
  { id: "designer", label: "AI Receipt Designer", icon: <Palette className="h-4 w-4" /> },
  { id: "emails", label: "Emails", icon: <MailCheck className="h-4 w-4" /> },
  { id: "vendor", label: "Vendor Profile", icon: <Store className="h-4 w-4" /> },
  {
    id: "approvals",
    label: "Vendor Approvals",
    icon: <ShieldCheck className="h-4 w-4" />,
    ownerOnly: true,
  },
];

export const Layout: React.FC<LayoutProps> = ({
  activeTab,
  onSelectTab,
  alertCount,
  pendingVendorCount = 0,
  isOwner = false,
  vendorProfile,
  userEmail,
  userName,
  isAuthenticated,
  onLogout,
  onOpenAuth,
  children,
}) => {
  const navItems = BASE_NAV_ITEMS.filter((item) => !item.ownerOnly || isOwner);

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-[#F5F8FC] text-[#091E53]">
      {/* Primary Sidebar (#091E53) */}
      <aside className="w-full md:w-64 shrink-0 bg-[#091E53] text-[#FFFFFF] flex flex-col border-b md:border-b-0 md:border-r border-[#D5DFEA]">
        <div className="px-5 py-4 border-b border-[#174EA6]/60 space-y-2.5">
          <div className="rounded-xl bg-[#FFFFFF] px-3 py-2 shadow-sm flex items-center justify-center">
            <img
              src="/ai-samrat-logo.png"
              alt="AI Samrat"
              className="h-9 w-auto object-contain"
            />
          </div>
          <div className="min-w-0">
            <div className="font-bold text-sm tracking-tight text-[#FFFFFF] truncate">
              {vendorProfile?.shop_name || "PayGen AI"}
            </div>
            {vendorProfile?.gstin && (
              <div className="text-[11px] font-medium text-[#00C2E8] truncate">
                GSTIN: {vendorProfile.gstin}
              </div>
            )}
          </div>
        </div>

        <nav className="flex-1 p-3 flex md:flex-col gap-1.5 overflow-x-auto md:overflow-x-visible">
          {navItems.map((item) => {
            const isActive = activeTab === item.id;
            const badge =
              item.id === "dashboard"
                ? alertCount
                : item.id === "approvals"
                ? pendingVendorCount
                : 0;
            return (
              <button
                key={item.id}
                onClick={() => onSelectTab(item.id)}
                className={`w-auto md:w-full whitespace-nowrap flex items-center justify-between gap-2.5 rounded-xl px-3 py-2.5 text-left transition shrink-0 ${
                  isActive
                    ? "bg-[#174EA6] text-[#FFFFFF] border border-[#00C2E8]/60 shadow-sm"
                    : "text-[#D5DFEA] hover:bg-[#174EA6]/50 hover:text-[#FFFFFF] border border-transparent"
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <span
                    className={`p-1.5 rounded-lg ${
                      isActive ? "bg-[#00C2E8] text-[#091E53]" : "bg-[#174EA6]/60 text-[#00C2E8]"
                    }`}
                  >
                    {item.icon}
                  </span>
                  <span className="text-sm font-semibold">{item.label}</span>
                </div>
                {badge > 0 && (
                  <span className="rounded-full bg-[#00C2E8] text-[#091E53] px-2 py-0.5 text-[11px] font-bold">
                    {badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </aside>

      {/* Main App Canvas (#F5F8FC) */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="bg-[#FFFFFF] border-b border-[#D5DFEA] px-6 py-4 flex items-center justify-between gap-4">
          <h1 className="text-lg font-bold text-[#091E53]">
            {navItems.find((n) => n.id === activeTab)?.label}
          </h1>
          <div className="flex items-center gap-3">
            {isOwner && (
              <span className="rounded-full bg-[#091E53] px-3 py-1 text-xs font-semibold text-[#00C2E8]">
                OWNER
              </span>
            )}
            {isAuthenticated ? (
              <div className="flex items-center gap-3">
                <div className="text-right leading-tight hidden sm:block">
                  <div className="text-xs font-bold text-[#091E53]">
                    {userName || "Vendor Account"}
                  </div>
                  <div className="text-[11px] text-[#174EA6]">{userEmail}</div>
                </div>
                <button
                  onClick={() => onLogout()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#2476D2] hover:bg-[#174EA6] px-3 py-1.5 text-xs font-semibold text-[#FFFFFF] shrink-0 transition"
                  title="Logout"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Logout
                </button>
              </div>
            ) : (
              <button
                onClick={onOpenAuth}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#2476D2] hover:bg-[#174EA6] px-3 py-1.5 text-xs font-semibold text-[#FFFFFF] shrink-0 transition"
              >
                <LogIn className="h-3.5 w-3.5" />
                Sign In / Register
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 p-6 max-w-7xl w-full mx-auto">{children}</main>

        <footer className="border-t border-[#D5DFEA] bg-[#FFFFFF] px-6 py-3 text-center text-xs text-[#174EA6]">
          &copy; {new Date().getFullYear()} AI Samrat Private Limited. All rights reserved.
        </footer>
      </div>
    </div>
  );
};
