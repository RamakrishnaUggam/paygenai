import React from "react";
import {
  BarChart3,
  Barcode,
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
import { ThemeToggle } from "./ThemeToggle";

export type NavTab =
  | "dashboard"
  | "create"
  | "catalog"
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
  { id: "catalog", label: "Barcode Catalog", icon: <Barcode className="h-4 w-4" /> },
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
  const navItems = BASE_NAV_ITEMS.filter((item) => !item.ownerOnly || isOwner).map((item) =>
    item.id === "vendor" && isOwner ? { ...item, label: "Profile" } : item
  );

  return (
    <div className="app-shell min-h-screen flex flex-col md:flex-row bg-[radial-gradient(circle_at_top_right,_#E0F2FE_0%,_#F5F8FC_45%,_#EFF6FF_100%)] dark:bg-[radial-gradient(circle_at_top_right,_#13295A_0%,_#071126_55%,_#040B1A_100%)] text-[#091E53] dark:text-[#F1F5F9]">
      {/* Primary Sidebar */}
      <aside className="w-full md:w-64 shrink-0 bg-gradient-to-b from-[#091E53] via-[#0F2D7A] to-[#0A225C] dark:from-[#0A1736] dark:via-[#0D1B38] dark:to-[#071126] text-[#FFFFFF] flex flex-col border-b md:border-b-0 md:border-r border-[#D5DFEA] dark:border-[#1E3A6E]">
        <div className="px-5 py-4 border-b border-[#174EA6]/60 dark:border-[#1E3A6E] space-y-2.5">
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
              <div className="text-[11px] font-medium text-[#00C2E8] dark:text-[#38BDF8] truncate">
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
                    ? "bg-gradient-to-r from-[#1D4ED8] to-[#0EA5E9] dark:from-[#1E40AF] dark:to-[#0284C7] text-[#FFFFFF] border border-[#38BDF8]/70 shadow-sm"
                    : "text-[#D5DFEA] hover:bg-[#174EA6]/50 dark:hover:bg-[#13264D]/80 hover:text-[#FFFFFF] border border-transparent"
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <span
                    className={`p-1.5 rounded-lg ${
                      isActive
                        ? "bg-[#00C2E8] dark:bg-[#38BDF8] text-[#091E53]"
                        : "bg-[#174EA6]/60 dark:bg-[#1E3A6E] text-[#00C2E8] dark:text-[#38BDF8]"
                    }`}
                  >
                    {item.icon}
                  </span>
                  <span className="text-sm font-semibold">{item.label}</span>
                </div>
                {badge > 0 && (
                  <span className="rounded-full bg-[#00C2E8] dark:bg-[#38BDF8] text-[#091E53] px-2 py-0.5 text-[11px] font-bold">
                    {badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </aside>

      {/* Main App Canvas */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="bg-[#FFFFFF] dark:bg-[#0D1B38] border-b border-[#D5DFEA] dark:border-[#1E3A6E] px-6 py-4 flex items-center justify-between gap-4">
          <h1 className="text-lg font-bold text-[#091E53] dark:text-[#F1F5F9]">
            {navItems.find((n) => n.id === activeTab)?.label}
          </h1>
          <div className="flex items-center gap-2.5 sm:gap-3">
            <ThemeToggle />
            {isOwner && (
              <span className="rounded-full bg-[#091E53] dark:bg-[#13264D] border border-transparent dark:border-[#38BDF8]/40 px-3 py-1 text-xs font-semibold text-[#00C2E8] dark:text-[#38BDF8]">
                OWNER
              </span>
            )}
            {isAuthenticated ? (
              <div className="flex items-center gap-3">
                <div className="text-right leading-tight hidden sm:block">
                  <div className="text-xs font-bold text-[#091E53] dark:text-[#F1F5F9]">
                    {userName || "Vendor Account"}
                  </div>
                  <div className="text-[11px] text-[#174EA6] dark:text-[#94A3B8]">{userEmail}</div>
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

        <footer className="border-t border-[#D5DFEA] dark:border-[#1E3A6E] bg-[#FFFFFF] dark:bg-[#0D1B38] px-6 py-3 text-center text-xs text-[#174EA6] dark:text-[#94A3B8]">
          &copy; {new Date().getFullYear()} AI Samrat Private Limited. All rights reserved.
        </footer>
      </div>
    </div>
  );
};
