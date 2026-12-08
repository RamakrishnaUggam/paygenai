import React, { useState } from "react";
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  CheckCircle2,
  Download,
  ExternalLink,
  FileWarning,
  Mail,
  RefreshCw,
  Trash2,
  Wallet,
} from "lucide-react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { api } from "../api/client";
import { StatusBadge } from "../components/StatusBadge";
import type { AnalyticsOverview, CurrencyCode, Transaction, TransactionStatus } from "../types";
import { formatMoney } from "../utils/currency";

interface DashboardPageProps {
  analytics: AnalyticsOverview | null;
  transactions: Transaction[];
  defaultCurrency: CurrencyCode;
  loading: boolean;
  onRefresh: () => Promise<void>;
}

export const DashboardPage: React.FC<DashboardPageProps> = ({
  analytics,
  transactions,
  defaultCurrency,
  loading,
  onRefresh,
}) => {
  const [ledgerTab, setLedgerTab] = useState<"revenue" | "expenses">("revenue");
  const [trendGranularity, setTrendGranularity] = useState<"daily" | "weekly" | "monthly">("daily");
  const [busyId, setBusyId] = useState<number | null>(null);
  const [feedback, setFeedback] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const incomeRows = transactions.filter((t) => t.type === "INCOME");
  const expenseRows = transactions.filter((t) => t.type === "EXPENSE");

  const handleStatusChange = async (tx: Transaction, newStatus: TransactionStatus) => {
    setBusyId(tx.id);
    setFeedback(null);
    try {
      await api.updateTransactionStatus(tx.id, newStatus, true);
      setFeedback({ type: "ok", text: `Updated #${tx.invoice_number} to ${newStatus}.` });
      await onRefresh();
    } catch (err) {
      setFeedback({ type: "err", text: (err as Error).message });
    } finally {
      setBusyId(null);
    }
  };

  const handleTogglePaid = async (tx: Transaction) => {
    setBusyId(tx.id);
    setFeedback(null);
    try {
      await api.updatePaidStatus(tx.id, !tx.is_paid);
      setFeedback({
        type: "ok",
        text: `Bill #${tx.invoice_number} marked as ${!tx.is_paid ? "PAID" : "UNPAID"}.`,
      });
      await onRefresh();
    } catch (err) {
      setFeedback({ type: "err", text: (err as Error).message });
    } finally {
      setBusyId(null);
    }
  };

  const handleGeneratePdf = async (tx: Transaction) => {
    setBusyId(tx.id);
    setFeedback(null);
    try {
      await api.generatePdf(tx.id);
      setFeedback({ type: "ok", text: `Generated PDF for #${tx.invoice_number}.` });
      await onRefresh();
    } catch (err) {
      setFeedback({ type: "err", text: (err as Error).message });
    } finally {
      setBusyId(null);
    }
  };

  const handleSendEmail = async (tx: Transaction) => {
    setBusyId(tx.id);
    setFeedback(null);
    try {
      const log = await api.resendReceiptEmail(tx.id);
      setFeedback({
        type: log.status === "SENT" ? "ok" : "err",
        text: `Email to ${log.recipient_email}: ${log.status} — ${log.smtp_response}`,
      });
      await onRefresh();
    } catch (err) {
      setFeedback({ type: "err", text: (err as Error).message });
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (tx: Transaction) => {
    setBusyId(tx.id);
    setFeedback(null);
    try {
      await api.deleteTransaction(tx.id);
      await onRefresh();
    } catch (err) {
      setFeedback({ type: "err", text: (err as Error).message });
    } finally {
      setBusyId(null);
    }
  };

  const trendData = analytics?.revenue_trends[trendGranularity] || [];

  return (
    <div className="space-y-6">
      {feedback && (
        <div className="rounded-xl border border-[#00C2E8] bg-[#FFFFFF] px-4 py-3 text-sm flex items-center justify-between text-[#091E53]">
          <span>{feedback.text}</span>
          <button
            onClick={() => setFeedback(null)}
            className="text-xs font-semibold text-[#174EA6] hover:underline ml-4"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Top KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="corporate-card p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-[#174EA6]">
              Total Revenue
            </span>
            <span className="p-2 rounded-lg bg-[#00C2E8]/15 text-[#091E53]">
              <ArrowUpRight className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-3 text-2xl font-bold text-[#091E53]">
            {formatMoney(analytics?.total_revenue ?? 0, defaultCurrency)}
          </div>
        </div>

        <div className="corporate-card p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-[#174EA6]">
              Total Expenses
            </span>
            <span className="p-2 rounded-lg bg-[#174EA6]/10 text-[#174EA6]">
              <ArrowDownRight className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-3 text-2xl font-bold text-[#091E53]">
            {formatMoney(analytics?.total_expenses ?? 0, defaultCurrency)}
          </div>
        </div>

        <div className="corporate-card p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-[#174EA6]">
              TOTAL INCOME
            </span>
            <span className="p-2 rounded-lg bg-[#091E53] text-[#00C2E8]">
              <Wallet className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-3 text-2xl font-bold text-[#091E53]">
            {formatMoney(analytics?.net_cash ?? 0, defaultCurrency)}
          </div>
        </div>

        <div className="corporate-card p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-[#174EA6]">
              Pending / Unpaid
            </span>
            <span className="p-2 rounded-lg bg-[#2476D2]/15 text-[#2476D2]">
              <AlertTriangle className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-3 text-2xl font-bold text-[#091E53]">
            {analytics?.pending_unpaid_count ?? 0}{" "}
            <span className="text-sm font-medium text-[#174EA6]">
              ({formatMoney(analytics?.pending_unpaid_amount ?? 0, defaultCurrency)})
            </span>
          </div>
        </div>
      </div>

      {/* Reconciliation Alerts Engine */}
      <div className="corporate-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#D5DFEA]">
          <div className="flex items-center gap-2.5">
            <FileWarning className="h-5 w-5 text-[#2476D2]" />
            <h2 className="text-base font-bold text-[#091E53]">Required Actions</h2>
          </div>
          <button onClick={() => onRefresh()} disabled={loading} className="corporate-btn-secondary">
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            Run Checks
          </button>
        </div>

        {!analytics || analytics.reconciliation_alerts.length === 0 ? (
          <div className="mt-4 flex items-center gap-2.5 rounded-lg bg-[#F5F8FC] border border-[#D5DFEA] px-4 py-3 text-sm text-[#091E53]">
            <CheckCircle2 className="h-4 w-4 text-[#00C2E8]" />
            <span>No reconciliation issues detected.</span>
          </div>
        ) : (
          <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-3">
            {analytics.reconciliation_alerts.map((alert) => (
              <div
                key={alert.id}
                className="rounded-xl border border-[#D5DFEA] bg-[#F5F8FC] p-3.5 flex items-start justify-between gap-3"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                        alert.severity === "high"
                          ? "bg-[#091E53] text-[#00C2E8]"
                          : "bg-[#2476D2]/15 text-[#174EA6]"
                      }`}
                    >
                      {alert.alert_type.replace("_", " ")}
                    </span>
                    <span className="text-sm font-semibold text-[#091E53]">{alert.title}</span>
                  </div>
                  <p className="mt-1 text-xs text-[#174EA6]">{alert.description}</p>
                </div>
                {alert.alert_type === "MISSING_PDF" && alert.transaction_ids[0] && (
                  <button
                    onClick={() => {
                      const found = transactions.find((t) => t.id === alert.transaction_ids[0]);
                      if (found) handleGeneratePdf(found);
                    }}
                    className="corporate-btn-primary text-xs px-3 py-1.5 shrink-0"
                  >
                    Fix PDF
                  </button>
                )}
                {alert.alert_type === "UNPAID_EXPENSE" && alert.transaction_ids[0] && (
                  <button
                    onClick={() => {
                      const found = transactions.find((t) => t.id === alert.transaction_ids[0]);
                      if (found) handleTogglePaid(found);
                    }}
                    className="corporate-btn-secondary text-xs px-3 py-1.5 shrink-0"
                  >
                    Mark Paid
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Money Received vs Money Spent Tabs */}
      <div className="corporate-card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#D5DFEA] px-5 py-3.5 bg-[#FFFFFF]">
          <div className="flex items-center gap-2">
            <button
              onClick={() => setLedgerTab("revenue")}
              className={`rounded-lg px-4 py-2 text-sm font-semibold transition ${
                ledgerTab === "revenue"
                  ? "bg-[#091E53] text-[#FFFFFF]"
                  : "bg-[#F5F8FC] text-[#174EA6] hover:text-[#091E53] border border-[#D5DFEA]"
              }`}
            >
              Income &bull; {incomeRows.length}
            </button>
            <button
              onClick={() => setLedgerTab("expenses")}
              className={`rounded-lg px-4 py-2 text-sm font-semibold transition ${
                ledgerTab === "expenses"
                  ? "bg-[#091E53] text-[#FFFFFF]"
                  : "bg-[#F5F8FC] text-[#174EA6] hover:text-[#091E53] border border-[#D5DFEA]"
              }`}
            >
              Expenses &bull; {expenseRows.length}
            </button>
          </div>
        </div>

        {ledgerTab === "revenue" ? (
          <div className="p-5 space-y-6">
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              {(["SUCCESS", "PENDING", "FAILED", "REFUNDED", "CANCELLED"] as const).map((st) => (
                <div key={st} className="rounded-xl border border-[#D5DFEA] bg-[#F5F8FC] p-3">
                  <div className="text-[11px] font-semibold text-[#174EA6]">{st}</div>
                  <div className="mt-1 text-xl font-bold text-[#091E53]">
                    {analytics?.income_status_counts?.[st] ?? 0}
                  </div>
                </div>
              ))}
            </div>

            <div className="rounded-xl border border-[#D5DFEA] p-4 bg-[#FFFFFF]">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                <h3 className="text-sm font-bold text-[#091E53]">Revenue vs. Expense Trends</h3>
                <div className="flex rounded-lg border border-[#D5DFEA] overflow-hidden text-xs font-semibold">
                  {(["daily", "weekly", "monthly"] as const).map((g) => (
                    <button
                      key={g}
                      onClick={() => setTrendGranularity(g)}
                      className={`px-3 py-1.5 capitalize ${
                        trendGranularity === g
                          ? "bg-[#2476D2] text-[#FFFFFF]"
                          : "bg-[#FFFFFF] text-[#091E53] hover:bg-[#F5F8FC]"
                      }`}
                    >
                      {g}
                    </button>
                  ))}
                </div>
              </div>
              <div className="h-64 w-full">
                {trendData.length === 0 ? (
                  <div className="h-full flex items-center justify-center text-sm text-[#174EA6]">
                    No transactions recorded yet.
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={trendData}>
                      <CartesianGrid stroke="#D5DFEA" strokeDasharray="3 3" />
                      <XAxis dataKey="label" tick={{ fill: "#091E53", fontSize: 12 }} />
                      <YAxis tick={{ fill: "#091E53", fontSize: 12 }} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: "#FFFFFF",
                          borderColor: "#D5DFEA",
                          borderRadius: 8,
                          color: "#091E53",
                        }}
                      />
                      <Area
                        type="monotone"
                        dataKey="revenue"
                        name="Revenue"
                        stroke="#00C2E8"
                        fill="#00C2E8"
                        fillOpacity={0.22}
                        strokeWidth={2.5}
                      />
                      <Area
                        type="monotone"
                        dataKey="expenses"
                        name="Expenses"
                        stroke="#091E53"
                        fill="#174EA6"
                        fillOpacity={0.14}
                        strokeWidth={2}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>

            <div className="overflow-x-auto rounded-xl border border-[#D5DFEA]">
              <table className="w-full text-left text-sm">
                <thead className="bg-[#F5F8FC] border-b border-[#D5DFEA] text-xs uppercase text-[#174EA6]">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Invoice #</th>
                    <th className="px-4 py-3 font-semibold">Customer / Shop</th>
                    <th className="px-4 py-3 font-semibold">GSTIN</th>
                    <th className="px-4 py-3 font-semibold">Total</th>
                    <th className="px-4 py-3 font-semibold">Status</th>
                    <th className="px-4 py-3 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#D5DFEA]">
                  {incomeRows.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-sm text-[#174EA6]">
                        No customer INCOME receipts recorded yet.
                      </td>
                    </tr>
                  ) : (
                    incomeRows.map((tx) => (
                      <tr key={tx.id} className="hover:bg-[#F5F8FC]/60">
                        <td className="px-4 py-3 font-semibold text-[#091E53]">{tx.invoice_number}</td>
                        <td className="px-4 py-3">
                          <div className="font-medium text-[#091E53]">{tx.vendor_or_customer_name}</div>
                          <div className="text-xs text-[#174EA6]">
                            {tx.vendor_shop_name ? `${tx.vendor_shop_name} • ` : ""}
                            {tx.email || "No email"}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-xs text-[#174EA6]">
                          {tx.vendor_gstin || tx.party_gstin || "—"}
                        </td>
                        <td className="px-4 py-3 font-bold text-[#091E53]">
                          {formatMoney(tx.total_amount, tx.currency)}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2">
                            <StatusBadge status={tx.status} />
                            <select
                              aria-label={`Change status for ${tx.invoice_number}`}
                              value={tx.status}
                              disabled={busyId === tx.id}
                              onChange={(e) =>
                                handleStatusChange(tx, e.target.value as TransactionStatus)
                              }
                              className="rounded border border-[#D5DFEA] bg-[#FFFFFF] px-1.5 py-1 text-xs text-[#091E53]"
                            >
                              <option value="SUCCESS">SUCCESS</option>
                              <option value="PENDING">PENDING</option>
                              <option value="FAILED">FAILED</option>
                              <option value="REFUNDED">REFUNDED</option>
                              <option value="CANCELLED">CANCELLED</option>
                            </select>
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            {(tx.status === "SUCCESS" || tx.status === "PENDING") && (
                              <>
                                <a
                                  href={api.getPdfUrl(tx.id)}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="corporate-btn-secondary px-2.5 py-1 text-xs"
                                >
                                  <Download className="h-3.5 w-3.5" /> PDF
                                </a>
                                <a
                                  href={`/receipt/${tx.id}`}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="corporate-btn-secondary px-2.5 py-1 text-xs"
                                  title="Open live receipt / UPI bill page"
                                >
                                  <ExternalLink className="h-3.5 w-3.5" />
                                </a>
                              </>
                            )}
                            {tx.status === "SUCCESS" && tx.email && (
                              <button
                                onClick={() => handleSendEmail(tx)}
                                disabled={busyId === tx.id}
                                className="corporate-btn-secondary px-2.5 py-1 text-xs"
                              >
                                <Mail className="h-3.5 w-3.5" /> Email
                              </button>
                            )}
                            <button
                              onClick={() => handleDelete(tx)}
                              disabled={busyId === tx.id}
                              className="rounded-lg border border-[#D5DFEA] p-1.5 text-[#174EA6] hover:bg-[#F5F8FC]"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {analytics && analytics.refund_cancel_history.length > 0 && (
              <div>
                <h3 className="text-sm font-bold text-[#091E53] mb-2">
                  Refunds & Cancellations History
                </h3>
                <div className="overflow-x-auto rounded-xl border border-[#D5DFEA]">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#F5F8FC] border-b border-[#D5DFEA] text-[#174EA6]">
                      <tr>
                        <th className="px-4 py-2.5">Invoice #</th>
                        <th className="px-4 py-2.5">Customer</th>
                        <th className="px-4 py-2.5">Amount</th>
                        <th className="px-4 py-2.5">Status</th>
                        <th className="px-4 py-2.5">Date</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#D5DFEA]">
                      {analytics.refund_cancel_history.map((tx) => (
                        <tr key={tx.id}>
                          <td className="px-4 py-2.5 font-semibold">{tx.invoice_number}</td>
                          <td className="px-4 py-2.5">{tx.vendor_or_customer_name}</td>
                          <td className="px-4 py-2.5 font-semibold">
                            {formatMoney(tx.total_amount, tx.currency)}
                          </td>
                          <td className="px-4 py-2.5">
                            <StatusBadge status={tx.status} />
                          </td>
                          <td className="px-4 py-2.5 text-[#174EA6]">
                            {new Date(tx.payment_date).toLocaleDateString()}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="p-5 space-y-6">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="rounded-xl border border-[#D5DFEA] p-4 bg-[#FFFFFF]">
                <h3 className="text-sm font-bold text-[#091E53] mb-3">Spend by Vendor</h3>
                <div className="h-56">
                  {!analytics || analytics.expense_by_vendor.length === 0 ? (
                    <div className="h-full flex items-center justify-center text-sm text-[#174EA6]">
                      No expense bills logged yet.
                    </div>
                  ) : (
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={analytics.expense_by_vendor}>
                        <CartesianGrid stroke="#D5DFEA" strokeDasharray="3 3" />
                        <XAxis dataKey="name" tick={{ fill: "#091E53", fontSize: 11 }} />
                        <YAxis tick={{ fill: "#091E53", fontSize: 11 }} />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: "#FFFFFF",
                            borderColor: "#D5DFEA",
                            borderRadius: 8,
                          }}
                        />
                        <Bar dataKey="amount" name="Spend" fill="#2476D2" radius={[6, 6, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  )}
                </div>
              </div>

              <div className="rounded-xl border border-[#D5DFEA] p-4 bg-[#FFFFFF]">
                <h3 className="text-sm font-bold text-[#091E53] mb-3">Spend by Department</h3>
                <div className="h-56">
                  {!analytics || analytics.expense_by_department.length === 0 ? (
                    <div className="h-full flex items-center justify-center text-sm text-[#174EA6]">
                      No departmental expense breakdown yet.
                    </div>
                  ) : (
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={analytics.expense_by_department}>
                        <CartesianGrid stroke="#D5DFEA" strokeDasharray="3 3" />
                        <XAxis dataKey="name" tick={{ fill: "#091E53", fontSize: 11 }} />
                        <YAxis tick={{ fill: "#091E53", fontSize: 11 }} />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: "#FFFFFF",
                            borderColor: "#D5DFEA",
                            borderRadius: 8,
                          }}
                        />
                        <Bar dataKey="amount" name="Spend" fill="#00C2E8" radius={[6, 6, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  )}
                </div>
              </div>
            </div>

            <div className="overflow-x-auto rounded-xl border border-[#D5DFEA]">
              <table className="w-full text-left text-sm">
                <thead className="bg-[#F5F8FC] border-b border-[#D5DFEA] text-xs uppercase text-[#174EA6]">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Invoice #</th>
                    <th className="px-4 py-3 font-semibold">Vendor</th>
                    <th className="px-4 py-3 font-semibold">GSTIN</th>
                    <th className="px-4 py-3 font-semibold">Total</th>
                    <th className="px-4 py-3 font-semibold">Paid Toggle</th>
                    <th className="px-4 py-3 font-semibold">Status</th>
                    <th className="px-4 py-3 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#D5DFEA]">
                  {expenseRows.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-sm text-[#174EA6]">
                        No EXPENSE bills recorded yet.
                      </td>
                    </tr>
                  ) : (
                    expenseRows.map((tx) => (
                      <tr key={tx.id} className="hover:bg-[#F5F8FC]/60">
                        <td className="px-4 py-3 font-semibold text-[#091E53]">{tx.invoice_number}</td>
                        <td className="px-4 py-3">
                          <div className="font-medium text-[#091E53]">{tx.vendor_or_customer_name}</div>
                          <div className="text-xs text-[#174EA6]">
                            {tx.category} &bull; {tx.department}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-xs text-[#174EA6]">
                          {tx.vendor_gstin || tx.party_gstin || "—"}
                        </td>
                        <td className="px-4 py-3 font-bold text-[#091E53]">
                          {formatMoney(tx.total_amount, tx.currency)}
                        </td>
                        <td className="px-4 py-3">
                          <button
                            onClick={() => handleTogglePaid(tx)}
                            disabled={busyId === tx.id}
                            className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
                              tx.is_paid
                                ? "bg-[#00C2E8]/15 border-[#00C2E8] text-[#091E53]"
                                : "bg-[#FFFFFF] border-[#2476D2] text-[#2476D2] hover:bg-[#F5F8FC]"
                            }`}
                          >
                            {tx.is_paid ? "PAID" : "UNPAID"}
                          </button>
                        </td>
                        <td className="px-4 py-3">
                          <StatusBadge status={tx.status} />
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            {tx.status === "SUCCESS" && tx.pdf_exists && (
                              <a
                                href={api.getPdfUrl(tx.id)}
                                target="_blank"
                                rel="noreferrer"
                                className="corporate-btn-secondary px-2.5 py-1 text-xs"
                              >
                                <Download className="h-3.5 w-3.5" /> PDF
                              </a>
                            )}
                            <button
                              onClick={() => handleDelete(tx)}
                              disabled={busyId === tx.id}
                              className="rounded-lg border border-[#D5DFEA] p-1.5 text-[#174EA6] hover:bg-[#F5F8FC]"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
