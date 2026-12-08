import React, { useEffect, useState } from "react";
import { AlertCircle, CheckCircle2, Clock, Download, Printer, QrCode, ShieldCheck } from "lucide-react";
import { api } from "../api/client";
import { ThemeToggle } from "../components/ThemeToggle";
import type { PublicReceiptResponse, ReceiptThemeConfig } from "../types";
import { formatMoney } from "../utils/currency";
import { fontStyleToCss, getContrastTextColor, getReadableOnSurface } from "../utils/theme";

interface PublicReceiptPageProps {
  transactionId: number;
}

const DEFAULT_THEME: ReceiptThemeConfig = {
  layout_type: "corporate_modern",
  header_style: "banner_solid",
  table_style: "solid_header",
  font_style: "modern_sans",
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
        if (!cancelled) setError((err as Error).message || "Unable to load receipt.");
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
      <div className="app-shell min-h-screen bg-[#F5F8FC] dark:bg-[#071126] flex items-center justify-center p-6">
        <div className="corporate-card px-6 py-5 text-sm font-semibold text-[#091E53]">
          Loading receipt #{transactionId}...
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="app-shell min-h-screen bg-[#F5F8FC] dark:bg-[#071126] flex items-center justify-center p-6">
        <div className="corporate-card p-6 max-w-md w-full text-center space-y-3">
          <div className="mx-auto h-10 w-10 rounded-full bg-red-500/15 flex items-center justify-center text-red-500 font-bold">
            !
          </div>
          <h1 className="text-base font-bold text-[#091E53]">Receipt Unavailable</h1>
          <p className="text-xs text-[#475569]">
            {error || "This receipt does not exist or is not publicly available."}
          </p>
        </div>
      </div>
    );
  }

  const { transaction, design, has_upi_qr, upi_uri, upi_reminder, vendor_logo_data } = data;
  const theme = { ...DEFAULT_THEME, ...(design?.theme ?? {}) };
  const logoSrc = design?.logo_url ? api.resolveAssetUrl(design.logo_url) : vendor_logo_data || null;
  const shopName = transaction.vendor_shop_name || "PayGen Enterprise";
  const paymentDate = new Date(transaction.payment_date || transaction.created_at).toLocaleString();

  const isBannerOrSplit =
    theme.header_style === "banner_solid" || theme.header_style === "split_badge";
  const headerTextColor = isBannerOrSplit
    ? getContrastTextColor(
        theme.header_style === "split_badge" ? theme.secondary_color : theme.primary_color
      )
    : getReadableOnSurface(theme.primary_color, theme.surface_color);
  const badgeTextColor = getContrastTextColor(theme.accent_color);
  const surfaceText = getContrastTextColor(theme.surface_color, "#0F172A", "#F1F5F9");
  const surfaceMuted = getContrastTextColor(theme.surface_color, "#475569", "#CBD5E1");
  const headingAccent = getReadableOnSurface(theme.primary_color, theme.surface_color);
  const secondaryAccent = getReadableOnSurface(theme.secondary_color, theme.surface_color);
  const useLightTableHeader =
    theme.layout_type === "classic_ledger" ||
    theme.table_style === "striped_ledger" ||
    theme.table_style === "minimal_clean";

  return (
    <div className="app-shell min-h-screen bg-[#F5F8FC] dark:bg-[#071126] py-8 px-4 print:bg-white print:py-0">
      <div className="max-w-2xl mx-auto space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#091E53] dark:text-[#F1F5F9]">
            <ShieldCheck className="h-4 w-4 text-[#00C2E8] dark:text-[#38BDF8]" />
            <span>
              {transaction.status === "SUCCESS"
                ? "PayGen AI Verified Live Receipt"
                : "PayGen AI Pending Bill"}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <ThemeToggle />
            <a
              href={api.getPdfUrl(transaction.id)}
              target="_blank"
              rel="noreferrer"
              className="corporate-btn-secondary text-xs"
            >
              <Download className="h-3.5 w-3.5" />
              Download PDF
            </a>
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
          className="receipt-paper rounded-xl overflow-hidden shadow-md bg-white"
          style={{
            backgroundColor: theme.surface_color,
            border: `1px solid ${theme.border_color}`,
            fontFamily: fontStyleToCss(theme.font_style),
            color: surfaceText,
          }}
        >
          <div
            className="px-6 py-5 flex items-center justify-between gap-4"
            style={{
              background:
                theme.header_style === "banner_solid"
                  ? theme.primary_color
                  : theme.header_style === "split_badge"
                  ? `linear-gradient(90deg, ${theme.secondary_color} 62%, ${theme.primary_color} 62%)`
                  : theme.surface_color,
              color: headerTextColor,
              borderLeft:
                theme.header_style === "accent_stripe"
                  ? `8px solid ${theme.primary_color}`
                  : undefined,
              borderBottom: `3px solid ${theme.accent_color}`,
            }}
          >
            <div className="flex items-center gap-3">
              {theme.show_logo && logoSrc ? (
                <img
                  src={logoSrc}
                  alt="Vendor logo"
                  className="h-12 w-12 rounded-md object-contain bg-white p-1"
                />
              ) : theme.show_logo ? (
                <div
                  className="h-10 w-10 rounded-md flex items-center justify-center font-bold text-sm"
                  style={{ backgroundColor: theme.accent_color, color: badgeTextColor }}
                >
                  {shopName.slice(0, 2).toUpperCase()}
                </div>
              ) : null}
              <div>
                <div className="text-lg font-bold tracking-tight">{shopName}</div>
                <div className="text-xs opacity-90">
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
                  color: badgeTextColor,
                }}
              >
                {theme.category_badge_label}
              </div>
              {theme.show_department_badge && (
                <div className="text-[11px] mt-1.5 opacity-90">
                  Dept: {transaction.department}
                </div>
              )}
            </div>
          </div>

          <div className="p-6 space-y-5 text-sm">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div>
                <div className="font-bold uppercase tracking-wide" style={{ color: secondaryAccent }}>
                  {transaction.type === "INCOME" ? "Billed To Customer" : "Vendor / Supplier"}
                </div>
                <div className="font-bold text-base mt-1" style={{ color: headingAccent }}>
                  {transaction.vendor_or_customer_name}
                </div>
                {transaction.party_gstin && (
                  <div className="mt-0.5" style={{ color: surfaceMuted }}>
                    Party GSTIN: {transaction.party_gstin}
                  </div>
                )}
                {transaction.email && (
                  <div className="mt-0.5" style={{ color: surfaceMuted }}>
                    {transaction.email}
                  </div>
                )}
              </div>

              <div className="sm:text-right space-y-1">
                <div style={{ color: surfaceMuted }}>
                  Date: <span className="font-semibold" style={{ color: surfaceText }}>{paymentDate}</span>
                </div>
                <div style={{ color: surfaceMuted }}>
                  Status:{" "}
                  <span
                    className={`font-bold ${
                      transaction.status === "SUCCESS" ? "text-emerald-600" : "text-amber-600"
                    }`}
                  >
                    {transaction.status}
                  </span>
                </div>
                <div style={{ color: surfaceMuted }}>
                  Settlement:{" "}
                  <span className="font-semibold" style={{ color: surfaceText }}>
                    {transaction.is_paid ? "PAID" : "UNPAID"} ({transaction.currency})
                  </span>
                </div>
              </div>
            </div>

            <div className="rounded-lg overflow-hidden" style={{ border: `1px solid ${theme.border_color}` }}>
              <table className="w-full text-xs">
                <thead
                  style={{
                    backgroundColor: useLightTableHeader ? "#F5F8FC" : theme.primary_color,
                    color: useLightTableHeader
                      ? headingAccent
                      : getContrastTextColor(theme.primary_color),
                  }}
                >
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
                      style={{
                        backgroundColor:
                          theme.table_style !== "minimal_clean" && i % 2 === 1
                            ? "rgba(245, 248, 252, 0.7)"
                            : theme.surface_color,
                        borderTop: `1px solid ${theme.border_color}`,
                      }}
                    >
                      <td
                        className={`px-3 py-2 font-medium ${
                          theme.table_style === "bordered_grid" ? "border-r" : ""
                        }`}
                        style={{ borderColor: theme.border_color }}
                      >
                        {it.name}
                      </td>
                      <td
                        className={`px-3 py-2 text-right ${
                          theme.table_style === "bordered_grid" ? "border-r" : ""
                        }`}
                        style={{ borderColor: theme.border_color }}
                      >
                        {it.qty}
                      </td>
                      <td
                        className={`px-3 py-2 text-right ${
                          theme.table_style === "bordered_grid" ? "border-r" : ""
                        }`}
                        style={{ borderColor: theme.border_color }}
                      >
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
                {theme.show_payment_stamp && transaction.status === "SUCCESS" && (
                  <div
                    className="rounded-lg px-3.5 py-2 text-xs inline-flex items-center gap-2"
                    style={{ border: `2px solid ${theme.accent_color}`, color: headingAccent }}
                  >
                    <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                    <div>
                      <div className="font-bold">PAYMENT VERIFIED: SUCCESS</div>
                      <div className="text-[10px]" style={{ color: secondaryAccent }}>
                        PayGen AI Verified Invoice
                      </div>
                    </div>
                  </div>
                )}
                {theme.show_payment_stamp && transaction.status === "PENDING" && (
                  <div
                    className="rounded-lg px-3.5 py-2 text-xs inline-flex items-center gap-2"
                    style={{ border: `2px solid ${theme.accent_color}`, color: headingAccent }}
                  >
                    <Clock className="h-4 w-4 text-amber-600" />
                    <div>
                      <div className="font-bold">PAYMENT STATUS: PENDING</div>
                      <div className="text-[10px]" style={{ color: secondaryAccent }}>
                        Awaiting Payment
                      </div>
                    </div>
                  </div>
                )}
              </div>

              <div className="w-60 space-y-1.5 text-xs">
                <div className="flex justify-between">
                  <span style={{ color: surfaceMuted }}>Subtotal</span>
                  <span className="font-semibold">
                    {formatMoney(transaction.subtotal, transaction.currency)}
                  </span>
                </div>
                {theme.show_tax_breakdown && (
                  <div className="flex justify-between">
                    <span style={{ color: surfaceMuted }}>Tax / GST</span>
                    <span className="font-semibold">
                      {formatMoney(transaction.tax, transaction.currency)}
                    </span>
                  </div>
                )}
                {theme.show_discount_row && transaction.discount > 0 && (
                  <div className="flex justify-between">
                    <span style={{ color: surfaceMuted }}>Discount</span>
                    <span className="font-semibold">
                      -{formatMoney(transaction.discount, transaction.currency)}
                    </span>
                  </div>
                )}
                <div
                  className="flex justify-between rounded-md px-3 py-2 text-sm font-bold"
                  style={{
                    backgroundColor: theme.primary_color,
                    color: getContrastTextColor(theme.primary_color),
                  }}
                >
                  <span>TOTAL AMOUNT</span>
                  <span>{formatMoney(transaction.total_amount, transaction.currency)}</span>
                </div>
              </div>
            </div>

            {theme.show_notes_footer && (
              <div
                className="pt-3 text-xs"
                style={{ borderTop: `1px solid ${theme.border_color}`, color: surfaceMuted }}
              >
                {theme.footer_note}
              </div>
            )}

            {/* Dynamic UPI Scan-to-Pay QR ONLY for PENDING INCOME bills */}
            {has_upi_qr && (
              <div
                className="pt-4 flex flex-col items-center justify-center text-center gap-1.5"
                style={{ borderTop: `1px dashed ${theme.border_color}` }}
              >
                <div
                  className="p-2 rounded-lg bg-white"
                  style={{ border: `1px solid ${theme.border_color}` }}
                >
                  <img
                    src={api.getPublicQrUrl(transaction.id)}
                    alt={`UPI Scan-to-Pay QR for invoice #${transaction.invoice_number}`}
                    className="h-28 w-28 object-contain"
                  />
                </div>
                <div
                  className="flex items-center gap-1 text-xs font-bold"
                  style={{ color: secondaryAccent }}
                >
                  <QrCode className="h-3.5 w-3.5" />
                  <span>Scan to Pay via UPI</span>
                </div>
                <div className="text-[11px]" style={{ color: surfaceMuted }}>
                  Payable: {formatMoney(transaction.total_amount, transaction.currency)} &bull; Invoice #
                  {transaction.invoice_number}
                </div>
                {upi_uri && (
                  <a
                    href={upi_uri}
                    className="text-[11px] font-semibold underline print:hidden"
                    style={{ color: secondaryAccent }}
                  >
                    Open in UPI App
                  </a>
                )}
              </div>
            )}

            {!has_upi_qr && upi_reminder && (
              <div
                className="rounded-lg px-3 py-2 text-xs flex items-center gap-2"
                style={{ border: `1px dashed ${theme.border_color}`, color: surfaceMuted }}
              >
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{upi_reminder}</span>
              </div>
            )}

            <div
              className="pt-2 flex flex-wrap items-center justify-between gap-2 text-[11px]"
              style={{ color: surfaceMuted }}
            >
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
