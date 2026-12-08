import React, { useState } from "react";
import { CheckCircle2, RefreshCw, ShieldCheck, XCircle } from "lucide-react";
import { api } from "../api/client";
import { StatusBadge } from "../components/StatusBadge";
import type { AppUser } from "../types";

interface OwnerApprovalsPageProps {
  ownerUid: string;
  vendors: AppUser[];
  loading: boolean;
  onRefresh: () => Promise<void>;
}

export const OwnerApprovalsPage: React.FC<OwnerApprovalsPageProps> = ({
  ownerUid,
  vendors,
  loading,
  onRefresh,
}) => {
  const [busyId, setBusyId] = useState<number | null>(null);
  const [feedback, setFeedback] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const pendingCount = vendors.filter((v) => v.approval_status === "PENDING").length;

  const handleApprove = async (vendor: AppUser) => {
    setBusyId(vendor.id);
    setFeedback(null);
    try {
      await api.approveVendor(vendor.id, ownerUid);
      setFeedback({
        type: "ok",
        text: `Approved ${vendor.email} for all current and future logins.`,
      });
      await onRefresh();
    } catch (err) {
      setFeedback({ type: "err", text: (err as Error).message });
    } finally {
      setBusyId(null);
    }
  };

  const handleReject = async (vendor: AppUser) => {
    setBusyId(vendor.id);
    setFeedback(null);
    try {
      await api.rejectVendor(vendor.id, ownerUid);
      setFeedback({ type: "ok", text: `Marked ${vendor.email} as REJECTED.` });
      await onRefresh();
    } catch (err) {
      setFeedback({ type: "err", text: (err as Error).message });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="corporate-card p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <span className="p-2.5 rounded-xl bg-[#091E53] text-[#00C2E8]">
            <ShieldCheck className="h-5 w-5" />
          </span>
          <div>
            <h2 className="text-base font-bold text-[#091E53]">Vendor First-Login Approvals</h2>
            <p className="text-xs text-[#174EA6]">
              {pendingCount} pending first-time {pendingCount === 1 ? "request" : "requests"}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => onRefresh()}
          disabled={loading}
          className="corporate-btn-secondary text-xs"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>

      {feedback && (
        <div
          className={`rounded-xl border px-4 py-3 text-xs font-medium flex items-center justify-between ${
            feedback.type === "ok"
              ? "border-[#00C2E8] bg-[#FFFFFF] text-[#091E53]"
              : "border-[#091E53] bg-[#FFFFFF] text-[#091E53]"
          }`}
        >
          <span>{feedback.text}</span>
          <button
            onClick={() => setFeedback(null)}
            className="text-xs font-semibold text-[#174EA6] hover:underline ml-4"
          >
            Dismiss
          </button>
        </div>
      )}

      <div className="corporate-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-[#F5F8FC] border-b border-[#D5DFEA] text-xs uppercase text-[#174EA6]">
              <tr>
                <th className="px-4 py-3 font-semibold">Vendor</th>
                <th className="px-4 py-3 font-semibold">Email</th>
                <th className="px-4 py-3 font-semibold">First Login Accepted</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 font-semibold">Registered</th>
                <th className="px-4 py-3 font-semibold text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#D5DFEA]">
              {vendors.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-sm text-[#174EA6]">
                    No vendors registered yet.
                  </td>
                </tr>
              ) : (
                vendors.map((v) => (
                  <tr key={v.id} className="hover:bg-[#F5F8FC]/60">
                    <td className="px-4 py-3 font-semibold text-[#091E53]">
                      {v.display_name || "Vendor"}
                    </td>
                    <td className="px-4 py-3 text-xs text-[#174EA6]">{v.email}</td>
                    <td className="px-4 py-3 text-xs font-semibold text-[#091E53]">
                      {v.first_login_accepted ? "Yes" : "No"}
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={v.approval_status} />
                    </td>
                    <td className="px-4 py-3 text-xs text-[#174EA6]">
                      {new Date(v.created_at).toLocaleString()}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-2">
                        {(!v.first_login_accepted || v.approval_status !== "APPROVED") && (
                          <button
                            type="button"
                            disabled={busyId === v.id}
                            onClick={() => handleApprove(v)}
                            className="corporate-btn-primary px-3 py-1.5 text-xs"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Approve Vendor
                          </button>
                        )}
                        {v.approval_status !== "REJECTED" && (
                          <button
                            type="button"
                            disabled={busyId === v.id}
                            onClick={() => handleReject(v)}
                            className="corporate-btn-secondary px-2.5 py-1.5 text-xs"
                          >
                            <XCircle className="h-3.5 w-3.5" />
                            Reject
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
