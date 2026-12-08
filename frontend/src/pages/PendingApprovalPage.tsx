import React from "react";
import { Clock, LogOut, RefreshCw, ShieldAlert } from "lucide-react";
import { ThemeToggle } from "../components/ThemeToggle";
import type { AppUser } from "../types";

interface PendingApprovalPageProps {
  appUser: AppUser;
  checking: boolean;
  onRecheck: () => Promise<void>;
  onLogout: () => Promise<void>;
}

export const PendingApprovalPage: React.FC<PendingApprovalPageProps> = ({
  appUser,
  checking,
  onRecheck,
  onLogout,
}) => {
  const isRejected = appUser.approval_status === "REJECTED";

  return (
    <div className="app-shell min-h-screen flex flex-col justify-between bg-[#F5F8FC] dark:bg-[#071126] text-[#091E53] dark:text-[#F1F5F9] px-4 py-6">
      <div className="w-full max-w-4xl mx-auto flex justify-end">
        <ThemeToggle />
      </div>
      <div className="my-auto mx-auto w-full max-w-lg">
        <div className="corporate-card p-8 space-y-6 text-center border border-[#D5DFEA]">
          <div
            className={`mx-auto h-14 w-14 rounded-2xl flex items-center justify-center ${
              isRejected ? "bg-[#091E53] text-[#FFFFFF]" : "bg-[#091E53] text-[#00C2E8]"
            }`}
          >
            {isRejected ? <ShieldAlert className="h-7 w-7" /> : <Clock className="h-7 w-7" />}
          </div>

          <div className="space-y-2">
            <span
              className={`inline-block rounded-full border px-3 py-0.5 text-xs font-bold tracking-wide ${
                isRejected
                  ? "bg-[#091E53]/10 border-[#091E53]/40 text-[#091E53]"
                  : "bg-[#00C2E8]/15 border-[#00C2E8] text-[#091E53]"
              }`}
            >
              {isRejected ? "APPROVAL REJECTED" : "PENDING FIRST APPROVAL"}
            </span>
            <h1 className="text-xl font-bold text-[#091E53]">
              {isRejected ? "Vendor Access Not Approved" : "Waiting for Owner First-Time Acceptance"}
            </h1>
            <p className="text-sm text-[#174EA6]">
              {isRejected
                ? "Your vendor account was not approved by the PayGen AI owner. Please contact the administrator."
                : "Your vendor account has been registered, and dashboard access is locked until the PayGen AI owner completes your one-time first-time approval. Once approved, all future logins will open immediately."}
            </p>
          </div>

          <div className="rounded-xl border border-[#D5DFEA] bg-[#F5F8FC] p-4 text-left text-xs space-y-1.5">
            <div className="flex justify-between">
              <span className="text-[#174EA6] font-semibold">Vendor Account</span>
              <span className="font-bold text-[#091E53]">
                {appUser.display_name || appUser.email}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#174EA6] font-semibold">Email</span>
              <span className="text-[#091E53]">{appUser.email}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#174EA6] font-semibold">Approval Status</span>
              <span className="font-bold text-[#174EA6]">{appUser.approval_status}</span>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-3">
            <button
              type="button"
              onClick={() => onRecheck()}
              disabled={checking}
              className="corporate-btn-primary flex-1 py-2.5"
            >
              <RefreshCw className={`h-4 w-4 ${checking ? "animate-spin" : ""}`} />
              {checking ? "Checking..." : "Check Approval Status"}
            </button>
            <button
              type="button"
              onClick={() => onLogout()}
              className="corporate-btn-secondary py-2.5 px-5"
            >
              <LogOut className="h-4 w-4" />
              Logout
            </button>
          </div>
        </div>
      </div>

      <footer className="text-center text-xs text-[#174EA6] pt-6">
        &copy; {new Date().getFullYear()} AI Samrat Private Limited. All rights reserved.
      </footer>
    </div>
  );
};
