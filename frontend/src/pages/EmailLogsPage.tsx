import React, { useMemo, useState } from "react";
import { MailCheck, RefreshCw, Search, Send, X } from "lucide-react";
import { api } from "../api/client";
import { StatusBadge } from "../components/StatusBadge";
import type { EmailLog, EmailStatus, Transaction } from "../types";

interface EmailLogsPageProps {
  logs: EmailLog[];
  transactions: Transaction[];
  onRefresh: () => Promise<void>;
}

export const EmailLogsPage: React.FC<EmailLogsPageProps> = ({
  logs,
  transactions,
  onRefresh,
}) => {
  const eligible = transactions.filter((t) => t.status === "SUCCESS");
  const [selectedTxId, setSelectedTxId] = useState<number>(eligible[0]?.id ?? 0);
  const [overrideEmail, setOverrideEmail] = useState("");
  const [sending, setSending] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"ALL" | EmailStatus>("ALL");

  const filteredLogs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return logs.filter((log) => {
      if (statusFilter !== "ALL" && log.status !== statusFilter) return false;
      if (!q) return true;
      return (
        (log.invoice_number || "").toLowerCase().includes(q) ||
        (log.customer_name || "").toLowerCase().includes(q) ||
        log.recipient_email.toLowerCase().includes(q) ||
        log.status.toLowerCase().includes(q) ||
        log.smtp_response.toLowerCase().includes(q)
      );
    });
  }, [logs, searchQuery, statusFilter]);

  const handleSend = async (txId: number, email?: string) => {
    setSending(true);
    setFeedback(null);
    try {
      const log = await api.resendReceiptEmail(txId, email || undefined);
      setFeedback(`Email #${log.id} (${log.status}): ${log.smtp_response}`);
      await onRefresh();
    } catch (err) {
      setFeedback(`Error: ${(err as Error).message}`);
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="corporate-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="p-2 rounded-xl bg-[#091E53] text-[#00C2E8]">
              <MailCheck className="h-5 w-5" />
            </span>
            <h2 className="text-base font-bold text-[#091E53]">Email Delivery & Resend</h2>
          </div>
          <button onClick={() => onRefresh()} className="corporate-btn-secondary text-xs">
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          <div className="md:col-span-5">
            <label className="block text-xs font-semibold text-[#091E53] mb-1">
              SUCCESS Transaction
            </label>
            <select
              value={selectedTxId}
              onChange={(e) => setSelectedTxId(Number(e.target.value))}
              className="corporate-input"
            >
              {eligible.length === 0 && <option value={0}>No SUCCESS transactions</option>}
              {eligible.map((t) => (
                <option key={t.id} value={t.id}>
                  #{t.invoice_number} — {t.vendor_or_customer_name} ({t.email || "no email"})
                </option>
              ))}
            </select>
          </div>
          <div className="md:col-span-4">
            <label className="block text-xs font-semibold text-[#091E53] mb-1">
              Recipient Email
            </label>
            <input
              type="email"
              value={overrideEmail}
              onChange={(e) => setOverrideEmail(e.target.value)}
              placeholder="customer@domain.com"
              className="corporate-input"
            />
          </div>
          <div className="md:col-span-3">
            <button
              disabled={sending || !selectedTxId}
              onClick={() => handleSend(selectedTxId, overrideEmail.trim())}
              className="corporate-btn-primary w-full"
            >
              <Send className="h-4 w-4" />
              {sending ? "Sending..." : "Send / Resend"}
            </button>
          </div>
        </div>

        {feedback && (
          <div className="rounded-xl border border-[#D5DFEA] bg-[#F5F8FC] px-4 py-3 text-xs text-[#091E53] break-all">
            {feedback}
          </div>
        )}
      </div>

      <div className="corporate-card overflow-hidden">
        <div className="px-5 py-4 border-b border-[#D5DFEA] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <h3 className="text-sm font-bold text-[#091E53]">Delivery Audit Log</h3>
            <span className="rounded-full bg-[#F5F8FC] border border-[#D5DFEA] px-3 py-0.5 text-xs font-semibold text-[#091E53]">
              {filteredLogs.length} / {logs.length} Events
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
            <div className="relative flex-1 md:w-72">
              <Search className="h-3.5 w-3.5 text-[#174EA6] absolute left-3 top-2.5" />
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search invoice, recipient, customer, status..."
                className="corporate-input pl-8 pr-7 py-1.5 text-xs"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  aria-label="Clear email search"
                  className="absolute right-2 top-2 text-[#475569] hover:text-[#091E53]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div className="flex rounded-lg border border-[#D5DFEA] overflow-hidden text-[11px] font-semibold">
              {(["ALL", "SENT", "FAILED", "PENDING"] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`px-2.5 py-1.5 transition ${
                    statusFilter === st
                      ? "bg-[#2476D2] text-white"
                      : "bg-[#FFFFFF] text-[#091E53] hover:bg-[#F5F8FC]"
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-[#F5F8FC] border-b border-[#D5DFEA] text-xs uppercase text-[#174EA6]">
              <tr>
                <th className="px-4 py-3 font-semibold">Timestamp</th>
                <th className="px-4 py-3 font-semibold">Invoice / Party</th>
                <th className="px-4 py-3 font-semibold">Recipient</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 font-semibold">Delivery Response</th>
                <th className="px-4 py-3 font-semibold text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#D5DFEA]">
              {filteredLogs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-sm text-[#174EA6]">
                    {logs.length === 0
                      ? "No email delivery attempts logged yet."
                      : "No matching email logs found."}
                  </td>
                </tr>
              ) : (
                filteredLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-[#F5F8FC]/60">
                    <td className="px-4 py-3 text-xs text-[#174EA6] whitespace-nowrap">
                      {new Date(log.sent_at).toLocaleString()}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-[#091E53]">
                        {log.invoice_number || `TX #${log.transaction_id}`}
                      </div>
                      <div className="text-xs text-[#174EA6]">{log.customer_name || ""}</div>
                    </td>
                    <td className="px-4 py-3 text-xs font-medium text-[#091E53]">
                      {log.recipient_email}
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={log.status} />
                    </td>
                    <td className="px-4 py-3 text-xs text-[#174EA6] max-w-md break-words">
                      {log.smtp_response}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        disabled={sending}
                        onClick={() => handleSend(log.transaction_id, log.recipient_email)}
                        className="corporate-btn-secondary px-2.5 py-1 text-xs"
                      >
                        Resend
                      </button>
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
