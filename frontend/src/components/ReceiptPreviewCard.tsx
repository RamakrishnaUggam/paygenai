import React from "react";
import { CheckCircle2, Clock, QrCode } from "lucide-react";
import { api } from "../api/client";
import type { CurrencyCode, ReceiptThemeConfig, TransactionStatus, TransactionType } from "../types";
import { formatMoney } from "../utils/currency";
import { fontStyleToCss, getContrastTextColor, getReadableOnSurface } from "../utils/theme";

export interface PreviewLineItem {
  name: string;
  qty: number;
  unit_price: number;
  line_total: number;
}

interface ReceiptPreviewCardProps {
  theme: ReceiptThemeConfig;
  shopName: string;
  vendorGstin?: string | null;
  logoSrc?: string | null;
  category: string;
  department: string;
  invoiceNumber: string;
  txType: TransactionType;
  status: TransactionStatus;
  partyName: string;
  partyEmail?: string | null;
  partyGstin?: string | null;
  currency: CurrencyCode;
  items: PreviewLineItem[];
  subtotal: number;
  tax: number;
  discount: number;
  totalAmount: number;
  upiId?: string | null;
  savedTransactionId?: number | null;
  paymentDate?: string;
}

export const ReceiptPreviewCard: React.FC<ReceiptPreviewCardProps> = ({
  theme,
  shopName,
  vendorGstin,
  logoSrc,
  category,
  department,
  invoiceNumber,
  txType,
  status,
  partyName,
  partyEmail,
  partyGstin,
  currency,
  items,
  subtotal,
  tax,
  discount,
  totalAmount,
  upiId,
  savedTransactionId,
  paymentDate,
}) => {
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

  const isPendingIncome = status === "PENDING" && txType === "INCOME";

  return (
    <div
      className="receipt-paper rounded-xl overflow-hidden shadow-md mx-auto w-full"
      style={{
        backgroundColor: theme.surface_color,
        border: `1px solid ${theme.border_color}`,
        fontFamily: fontStyleToCss(theme.font_style),
        color: surfaceText,
      }}
    >
      <div
        className="p-5 flex items-center justify-between gap-4"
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
        <div className="flex items-center gap-3 min-w-0">
          {theme.show_logo &&
            (logoSrc ? (
              <img
                src={logoSrc}
                alt="Vendor logo"
                className="h-11 w-11 object-contain rounded bg-white p-1 shrink-0"
              />
            ) : (
              <div
                className="h-10 w-10 rounded-lg flex items-center justify-center font-bold text-sm shrink-0"
                style={{ backgroundColor: theme.accent_color, color: badgeTextColor }}
              >
                {(shopName || "PG").slice(0, 2).toUpperCase()}
              </div>
            ))}
          <div className="min-w-0">
            <div className="text-lg font-bold leading-tight truncate">
              {shopName || "PayGen Enterprise"}
            </div>
            <div className="text-[11px] opacity-90 truncate">
              {category}
              {vendorGstin ? ` • GSTIN: ${vendorGstin}` : ""}
            </div>
          </div>
        </div>

        <div className="text-right shrink-0">
          <span
            className="inline-block rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider"
            style={{ backgroundColor: theme.accent_color, color: badgeTextColor }}
          >
            {theme.category_badge_label}
          </span>
          <div className="mt-1.5 text-xs font-bold">
            Invoice #{invoiceNumber || "INV-DRAFT"}
          </div>
        </div>
      </div>

      <div className="p-5 space-y-4 text-xs">
        <div
          className={`grid grid-cols-2 gap-3 ${
            theme.layout_type === "executive_split" ? "rounded-lg p-3" : ""
          }`}
          style={{
            backgroundColor:
              theme.layout_type === "executive_split" ? "rgba(245, 248, 252, 0.7)" : undefined,
            border:
              theme.layout_type === "executive_split"
                ? `1px solid ${theme.border_color}`
                : undefined,
          }}
        >
          <div>
            <div className="text-[10px] font-bold uppercase" style={{ color: secondaryAccent }}>
              {txType === "INCOME" ? "Billed To" : "Vendor / Supplier"}
            </div>
            <div className="font-bold text-sm mt-0.5" style={{ color: headingAccent }}>
              {partyName.trim() || (txType === "INCOME" ? "Customer Name" : "Vendor Name")}
            </div>
            {partyEmail && <div style={{ color: surfaceMuted }}>{partyEmail}</div>}
            {partyGstin && <div style={{ color: surfaceMuted }}>GSTIN: {partyGstin}</div>}
          </div>
          <div className="text-right space-y-0.5">
            <div className="text-[10px] font-bold uppercase" style={{ color: secondaryAccent }}>
              Receipt Info
            </div>
            <div style={{ color: surfaceText }}>
              Date: {paymentDate ? new Date(paymentDate).toLocaleDateString() : new Date().toLocaleDateString()}
            </div>
            {theme.show_department_badge && (
              <div style={{ color: surfaceMuted }}>
                Dept: {department || "General"} &bull; {status}
              </div>
            )}
          </div>
        </div>

        <div className="rounded-lg overflow-hidden" style={{ border: `1px solid ${theme.border_color}` }}>
          <table className="w-full text-left text-xs">
            <thead
              style={{
                backgroundColor: useLightTableHeader ? "#F5F8FC" : theme.primary_color,
                color: useLightTableHeader
                  ? headingAccent
                  : getContrastTextColor(theme.primary_color),
              }}
            >
              <tr>
                <th className="px-3 py-2">Description</th>
                <th className="px-3 py-2 text-right">Qty</th>
                <th className="px-3 py-2 text-right">Unit</th>
                <th className="px-3 py-2 text-right">Total</th>
              </tr>
            </thead>
            <tbody>
              {items.map((it, i) => (
                <tr
                  key={i}
                  style={{
                    backgroundColor:
                      theme.table_style !== "minimal_clean" && i % 2 === 1
                        ? "rgba(245, 248, 252, 0.7)"
                        : theme.surface_color,
                    borderTop: `1px solid ${theme.border_color}`,
                  }}
                >
                  <td
                    className={`px-3 py-2 ${
                      theme.table_style === "bordered_grid" ? "border-r" : ""
                    }`}
                    style={{ borderColor: theme.border_color }}
                  >
                    {it.name || `Item #${i + 1}`}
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
                    {formatMoney(it.unit_price, currency)}
                  </td>
                  <td className="px-3 py-2 text-right font-semibold">
                    {formatMoney(it.line_total, currency)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            {theme.show_payment_stamp && status === "SUCCESS" && (
              <div
                className="rounded-lg px-3 py-1.5 text-[11px] inline-flex items-center gap-1.5"
                style={{ border: `2px solid ${theme.accent_color}`, color: headingAccent }}
              >
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                <div>
                  <div className="font-bold">PAYMENT VERIFIED: SUCCESS</div>
                  <div className="text-[10px]" style={{ color: secondaryAccent }}>
                    PayGen AI Verified Invoice
                  </div>
                </div>
              </div>
            )}
            {theme.show_payment_stamp && status === "PENDING" && (
              <div
                className="rounded-lg px-3 py-1.5 text-[11px] inline-flex items-center gap-1.5"
                style={{ border: `2px solid ${theme.accent_color}`, color: headingAccent }}
              >
                <Clock className="h-3.5 w-3.5 text-amber-600" />
                <div>
                  <div className="font-bold">PAYMENT STATUS: PENDING</div>
                  <div className="text-[10px]" style={{ color: secondaryAccent }}>
                    {txType === "INCOME" ? "Payable via UPI" : "Awaiting settlement"}
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="w-52 space-y-1 text-xs">
            <div className="flex justify-between">
              <span style={{ color: surfaceMuted }}>Subtotal</span>
              <span className="font-semibold">{formatMoney(subtotal, currency)}</span>
            </div>
            {theme.show_tax_breakdown && (
              <div className="flex justify-between">
                <span style={{ color: surfaceMuted }}>Tax / GST</span>
                <span className="font-semibold">{formatMoney(tax, currency)}</span>
              </div>
            )}
            {theme.show_discount_row && discount > 0 && (
              <div className="flex justify-between">
                <span style={{ color: surfaceMuted }}>Discount</span>
                <span className="font-semibold">-{formatMoney(discount, currency)}</span>
              </div>
            )}
            <div
              className="flex justify-between rounded-md px-3 py-1.5 text-sm font-bold"
              style={{
                backgroundColor: theme.primary_color,
                color: getContrastTextColor(theme.primary_color),
              }}
            >
              <span>TOTAL</span>
              <span>{formatMoney(totalAmount, currency)}</span>
            </div>
          </div>
        </div>

        {theme.show_notes_footer && (
          <div
            className="pt-2.5 text-[11px]"
            style={{ borderTop: `1px solid ${theme.border_color}`, color: surfaceMuted }}
          >
            {theme.footer_note}
          </div>
        )}

        {/* Dynamic UPI Scan-to-Pay QR strictly ONLY for PENDING INCOME bills */}
        {isPendingIncome && (
          <div
            className="pt-3 flex flex-col items-center justify-center text-center gap-1"
            style={{ borderTop: `1px dashed ${theme.border_color}` }}
          >
            {upiId ? (
              <>
                {savedTransactionId ? (
                  <div
                    className="p-1.5 rounded-lg bg-white inline-block"
                    style={{ border: `1px solid ${theme.border_color}` }}
                  >
                    <img
                      src={api.getPublicQrUrl(savedTransactionId)}
                      alt={`UPI QR for invoice #${invoiceNumber}`}
                      className="h-24 w-24 object-contain"
                    />
                  </div>
                ) : (
                  <div
                    className="h-20 w-20 rounded-lg flex flex-col items-center justify-center bg-[#F5F8FC]"
                    style={{ border: `1px dashed ${theme.accent_color}`, color: headingAccent }}
                  >
                    <QrCode className="h-9 w-9" />
                    <span className="text-[9px] font-bold mt-1">UPI QR READY</span>
                  </div>
                )}
                <div
                  className="flex items-center gap-1 text-[11px] font-bold"
                  style={{ color: secondaryAccent }}
                >
                  <QrCode className="h-3.5 w-3.5" />
                  <span>Scan to Pay via UPI</span>
                </div>
                <div className="text-[10px]" style={{ color: surfaceMuted }}>
                  {upiId} &bull; {formatMoney(totalAmount, currency)} &bull; Invoice #
                  {invoiceNumber || "DRAFT"}
                </div>
              </>
            ) : (
              <div
                className="text-[11px] px-3 py-1.5 rounded-lg"
                style={{ border: `1px dashed ${theme.border_color}`, color: surfaceMuted }}
              >
                Add your <strong>UPI ID</strong> in <strong>Vendor Profile</strong> to display the Scan-to-Pay QR code.
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
