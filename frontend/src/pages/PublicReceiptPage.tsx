import React, { useEffect, useState } from "react";
import { CheckCircle2, Download, Printer, QrCode, ShieldCheck } from "lucide-react";
import { api } from "../api/client";
import type { PublicReceiptResponse, ReceiptThemeConfig } from "../types";
import { formatMoney } from "../utils/currency";

interface PublicReceiptPageProps {
  transactionId: number;
}

const DEFAULT_THEME: ReceiptThemeConfig = {
  layout_type: "corporate_modern",
  header_style: "banner_solid",
  primary_color: "#091E53",
  secondary_color: "#174EA6",
  accent_color: "#00C2E8",
  surface_color: "#FFFFFF",
  border_color: "#D5DFEA",
  show_logo: true,
  show_tax_breakdown: true,
  show_discount_row: true,
  show_department_badge: true,
  show_payment_stamp: true,
  show_notes_footer: true,
  footer_note: "Thank you for your business. Generated and verified by PayGen AI.",
  category_badge_label: "VERIFIED RECEIPT",
  rationale: "",
};

export const PublicReceiptPage: React.FC<PublicReceiptPageProps> = ({ transactionId }) => {
  const [data, setData] = useState<PublicReceiptResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    api
      .getPublicReceipt(transactionId)
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch((err) => {
        if (!cancelled) setError((err as Error).message || "Unable to load verified receipt.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [transactionId]);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F5F8FC] flex items-center justify-center p-6">
        <div className="corporate-card px-6 py-5 text-sm font-semibold text-[#091E53]">
          Loading verified receipt #{transactionId}...
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="min-h-screen bg-[#F5F8FC] flex items-center justify-center p-6">
        <div className="corporate-card p-6 max-w-md w-full text-center space-y-3">
          <div className="mx-auto h-10 w-10 rounded-full bg-red-50 flex items-center justify-center text-red-600 font-bold">
            !
          </div>
          <h1 className="text-base font-bold text-[#091E53]">Receipt Unavailable</h1>
          <p className="text-xs text-[#475569]">
            {error || "This receipt does not exist or has not been verified."}
          </p>
        </div>
      </div>
    );
  }

  const { transaction, design, receipt_url } = data;
  const theme = design?.theme ?? DEFAULT_THEME;
  const logoUrl = design?.logo_url ? api.resolveAssetUrl(design.logo_url) : null;
  const shopName = transaction.vendor_shop_name || "PayGen Enterprise";
  const paymentDate = new Date(transaction.payment_date || transaction.created_at).toLocaleString();

  return (
    <div className="min-h-screen bg-[#F5F8FC] py-8 px-4 print:bg-white print:py-0">
      <div className="max-w-2xl mx-auto space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#091E53]">
            <ShieldCheck className="h-4 w-4 text-[#00C2E8]" />
            <span>PayGen AI Verified Live Receipt</span>
          </div>
          <div className="flex items-center gap-2">
            {(transaction.pdf_exists || transaction.status === "SUCCESS") && (
              <a
                href={api.getPdfUrl(transaction.id)}
                target="_blank"
                rel="noreferrer"
                className="corporate-btn-secondary text-xs"
              >
                <Download className="h-3.5 w-3.5" />
                Download PDF
              </a>
            )}
            <button
              type="button"
              onClick={() => window.print()}
              className="corporate-btn-primary text-xs"
            >
              <Printer className="h-3.5 w-3.5" />
              Print Receipt
            </button>
          </div>
        </div>

        <div
          className="rounded-xl overflow-hidden shadow-md bg-white"
          style={{
            backgroundColor: theme.surface_color,
            border: `1px solid ${theme.border_color}`,
          }}
        >
          <div
            className="px-6 py-5 flex items-center justify-between gap-4"
            style={{
              backgroundColor:
                theme.header_style === "banner_solid" || theme.header_style === "split_badge"
                  ? theme.primary_color
                  : theme.surface_color,
              color:
                theme.header_style === "banner_solid" || theme.header_style === "split_badge"
                  ? "#FFFFFF"
                  : theme.primary_color,
              borderBottom: `3px solid ${theme.accent_color}`,
            }}
          >
            <div className="flex items-center gap-3">
              {theme.show_logo && logoUrl ? (
                <img
                  src={logoUrl}
                  alt="Vendor logo"
                  className="h-12 w-12 rounded-md object-contain bg-white p-1"
                />
              ) : theme.show_logo ? (
                <div
                  className="h-10 w-10 rounded-md flex items-center justify-center font-bold text-sm"
                  style={{ backgroundColor: theme.accent_color, color: theme.primary_color }}
                >
                  {shopName.slice(0, 2).toUpperCase()}
                </div>
              ) : null}
              <div>
                <div className="text-lg font-bold tracking-tight">{shopName}</div>
                <div className="text-xs opacity-85">
                  Invoice #{transaction.invoice_number}
                  {transaction.vendor_gstin ? ` • GSTIN ${transaction.vendor_gstin}` : ""}
                </div>
              </div>
            </div>

            <div className="text-right">
              <div
                className="inline-block rounded-full px-3 py-1 text-[10px] font-bold uppercase tracking-wider"
                style={{
                  backgroundColor: theme.accent_color,
                  color: theme.primary_color,
                }}
              >
                {theme.category_badge_label}
              </div>
              {theme.show_department_badge && (
                <div className="text-[11px] mt-1.5 opacity-85">
                  Dept: {transaction.department}
                </div>
              )}
            </div>
          </div>

          <div className="p-6 space-y-5 text-sm">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div>
                <div className="font-bold uppercase tracking-wide text-[#475569]">
                  {transaction.type === "INCOME" ? "Billed To Customer" : "Vendor / Supplier"}
                </div>
                <div className="font-bold text-base mt-1" style={{ color: theme.primary_color }}>
                  {transaction.vendor_or_customer_name}
                </div>
                {transaction.party_gstin && (
                  <div className="text-[#475569] mt-0.5">Party GSTIN: {transaction.party_gstin}</div>
                )}
                {transaction.email && (
                  <div className="text-[#475569] mt-0.5">{transaction.email}</div>
                )}
              </div>

              <div className="sm:text-right space-y-1">
                <div className="text-[#475569]">
                  Date: <span className="font-semibold text-[#0F172A]">{paymentDate}</span>
                </div>
                <div className="text-[#475569]">
                  Status:{" "}
                  <span className="font-bold text-emerald-700">{transaction.status}</span>
                </div>
                <div className="text-[#475569]">
                  Settlement:{" "}
                  <span className="font-semibold text-[#0F172A]">
                    {transaction.is_paid ? "PAID" : "UNPAID"} ({transaction.currency})
                  </span>
                </div>
              </div>
            </div>

            <div className="rounded-lg overflow-hidden" style={{ border: `1px solid ${theme.border_color}` }}>
              <table className="w-full text-xs">
                <thead style={{ backgroundColor: theme.primary_color, color: "#FFFFFF" }}>
                  <tr>
                    <th className="px-3 py-2 text-left">Item Description</th>
                    <th className="px-3 py-2 text-right">Qty</th>
                    <th className="px-3 py-2 text-right">Unit Price</th>
                    <th className="px-3 py-2 text-right">Line Total</th>
                  </tr>
                </thead>
                <tbody>
                  {transaction.items.map((it, i) => (
                    <tr
                      key={`${it.name}-${i}`}
                      className={i % 2 === 1 ? "bg-[#F5F8FC]" : "bg-white"}
                      style={{ borderTop: `1px solid ${theme.border_color}` }}
                    >
                      <td className="px-3 py-2 font-medium text-[#0F172A]">{it.name}</td>
                      <td className="px-3 py-2 text-right">{it.qty}</td>
                      <td className="px-3 py-2 text-right">
                        {formatMoney(it.unit_price, transaction.currency)}
                      </td>
                      <td className="px-3 py-2 text-right font-semibold">
                        {formatMoney(it.line_total, transaction.currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                {theme.show_payment_stamp && (
                  <div
                    className="rounded-lg px-3.5 py-2 text-xs inline-flex items-center gap-2"
                    style={{ border: `2px solid ${theme.accent_color}`, color: theme.primary_color }}
                  >
                    <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                    <div>
                      <div className="font-bold">PAYMENT VERIFIED: SUCCESS</div>
                      <div className="text-[10px]" style={{ color: theme.secondary_color }}>
                        PayGen AI Verified Invoice
                      </div>
                    </div>
                  </div>
                )}
              </div>

              <div className="w-60 space-y-1.5 text-xs">
                <div className="flex justify-between">
                  <span className="text-[#475569]">Subtotal</span>
                  <span className="font-semibold">
                    {formatMoney(transaction.subtotal, transaction.currency)}
                  </span>
                </div>
                {theme.show_tax_breakdown && (
                  <div className="flex justify-between">
                    <span className="text-[#475569]">Tax / GST</span>
                    <span className="font-semibold">
                      {formatMoney(transaction.tax, transaction.currency)}
                    </span>
                  </div>
                )}
                {theme.show_discount_row && transaction.discount > 0 && (
                  <div className="flex justify-between">
                    <span className="text-[#475569]">Discount</span>
                    <span className="font-semibold">
                      -{formatMoney(transaction.discount, transaction.currency)}
                    </span>
                  </div>
                )}
                <div
                  className="flex justify-between rounded-md px-3 py-2 text-sm font-bold text-white"
                  style={{ backgroundColor: theme.primary_color }}
                >
                  <span>TOTAL AMOUNT</span>
                  <span>{formatMoney(transaction.total_amount, transaction.currency)}</span>
                </div>
              </div>
            </div>

            {theme.show_notes_footer && (
              <div
                className="pt-3 text-xs text-[#475569]"
                style={{ borderTop: `1px solid ${theme.border_color}` }}
              >
                {theme.footer_note}
              </div>
            )}

            {/* Bottom-center QR code */}
            <div
              className="pt-4 flex flex-col items-center justify-center text-center gap-1.5"
              style={{ borderTop: `1px dashed ${theme.border_color}` }}
            >
              <div
                className="p-1.5 rounded-lg bg-white"
                style={{ border: `1px solid ${theme.border_color}` }}
              >
                <img
                  src={api.getPublicQrUrl(transaction.id)}
                  alt={`QR code for receipt #${transaction.id}`}
                  className="h-24 w-24 object-contain"
                />
              </div>
              <div className="flex items-center gap-1 text-[11px] font-bold" style={{ color: theme.secondary_color }}>
                <QrCode className="h-3.5 w-3.5" />
                <span>Scan for live receipt</span>
              </div>
              <a
                href={receipt_url}
                className="text-[10px] text-[#475569] underline break-all print:no-underline"
              >
                {receipt_url}
              </a>
            </div>

            <div className="pt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#475569]">
              <span>
                {shopName} &bull; Record ID #{transaction.id}
              </span>
              <span>&copy; 2026 AI Samrat Private Limited</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
