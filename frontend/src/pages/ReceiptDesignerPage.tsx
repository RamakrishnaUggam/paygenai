import React, { useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Download,
  ExternalLink,
  ImagePlus,
  Palette,
  QrCode,
  Sparkles,
} from "lucide-react";
import { api } from "../api/client";
import type { DesignCategory, ReceiptThemeConfig, Transaction, VendorProfile } from "../types";
import { formatMoney } from "../utils/currency";

interface ReceiptDesignerPageProps {
  transactions: Transaction[];
  vendorProfile: VendorProfile | null;
  onRefresh: () => Promise<void>;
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
  footer_note: "Thank you for your business.",
  category_badge_label: "VERIFIED RECEIPT",
  rationale: "",
};

const CATEGORIES: DesignCategory[] = [
  "Education",
  "Retail",
  "Medical",
  "Professional Services",
  "Subscriptions",
];

export const ReceiptDesignerPage: React.FC<ReceiptDesignerPageProps> = ({
  transactions,
  vendorProfile,
  onRefresh,
}) => {
  const successTransactions = transactions.filter((t) => t.status === "SUCCESS");
  const [selectedTxId, setSelectedTxId] = useState<number>(
    successTransactions[0]?.id ?? transactions[0]?.id ?? 0
  );
  const [category, setCategory] = useState<DesignCategory>("Professional Services");
  const [purpose, setPurpose] = useState("Annual enterprise AI consulting & SaaS license");
  const [theme, setTheme] = useState<ReceiptThemeConfig>(DEFAULT_THEME);
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [recommending, setRecommending] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const activeTx = transactions.find((t) => t.id === selectedTxId) || successTransactions[0];

  const handleAskGemini = async () => {
    setRecommending(true);
    setMessage(null);
    try {
      const rec = await api.recommendDesign({
        category,
        purpose,
        brand_name: vendorProfile?.shop_name || "PayGen Enterprise",
      });
      setTheme(rec);
      setMessage({
        type: "ok",
        text: `Applied '${rec.layout_type}' + '${rec.header_style}': ${rec.rationale}`,
      });
    } catch (err) {
      setMessage({ type: "err", text: (err as Error).message });
    } finally {
      setRecommending(false);
    }
  };

  const handleUploadLogo = async (file: File) => {
    setMessage(null);
    try {
      const res = await api.uploadLogo(file);
      setLogoUrl(res.logo_url);
      setMessage({ type: "ok", text: "Logo uploaded." });
    } catch (err) {
      setMessage({ type: "err", text: (err as Error).message });
    }
  };

  const handleSaveAndRenderPdf = async () => {
    if (!activeTx) {
      setMessage({ type: "err", text: "Create at least one SUCCESS transaction first." });
      return;
    }
    setSaving(true);
    setMessage(null);
    try {
      await api.saveDesign({
        transaction_id: activeTx.id,
        category,
        theme,
        logo_url: logoUrl,
        regenerate_pdf: true,
      });
      await onRefresh();
      setMessage({
        type: "ok",
        text: `Saved theme & generated ReportLab PDF for #${activeTx.invoice_number}.`,
      });
    } catch (err) {
      setMessage({ type: "err", text: (err as Error).message });
    } finally {
      setSaving(false);
    }
  };

  const previewCurrency = activeTx?.currency || vendorProfile?.default_currency || "INR";
  const previewShop = activeTx?.vendor_shop_name || vendorProfile?.shop_name || "PayGen AI";
  const previewGstin = activeTx?.vendor_gstin || vendorProfile?.gstin;
  const previewItems = activeTx?.items?.length
    ? activeTx.items
    : [
        { name: "Core Platform Subscription", qty: 1, unit_price: 850, line_total: 850 },
        { name: "Onboarding Audit", qty: 2, unit_price: 175, line_total: 350 },
      ];
  const previewSub = activeTx ? activeTx.subtotal : 1200;
  const previewTax = activeTx ? activeTx.tax : 96;
  const previewDisc = activeTx ? activeTx.discount : 0;
  const previewTotal = activeTx ? activeTx.total_amount : 1296;

  return (
    <div className="space-y-6">
      <div className="corporate-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="p-2 rounded-xl bg-[#091E53] text-[#00C2E8]">
              <Palette className="h-5 w-5" />
            </span>
            <h2 className="text-base font-bold text-[#091E53]">AI Adaptive Receipt Designer</h2>
          </div>
          <button onClick={() => setTheme(DEFAULT_THEME)} className="corporate-btn-secondary text-xs">
            Reset Palette
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          <div className="md:col-span-3">
            <label className="block text-xs font-semibold text-[#091E53] mb-1">Category</label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as DesignCategory)}
              className="corporate-input"
            >
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div className="md:col-span-6">
            <label className="block text-xs font-semibold text-[#091E53] mb-1">Purpose</label>
            <input
              value={purpose}
              onChange={(e) => setPurpose(e.target.value)}
              className="corporate-input"
            />
          </div>
          <div className="md:col-span-3">
            <button
              onClick={handleAskGemini}
              disabled={recommending}
              className="corporate-btn-primary w-full"
            >
              <Sparkles className="h-4 w-4" />
              {recommending ? "Designing..." : "Generate AI Theme"}
            </button>
          </div>
        </div>

        {message && (
          <div
            className={`rounded-xl border px-4 py-3 text-xs flex items-center gap-2 ${
              message.type === "ok"
                ? "border-[#00C2E8] bg-[#F5F8FC] text-[#091E53]"
                : "border-[#091E53] bg-[#F5F8FC] text-[#091E53]"
            }`}
          >
            {message.type === "ok" ? (
              <CheckCircle2 className="h-4 w-4 text-[#00C2E8] shrink-0" />
            ) : (
              <AlertCircle className="h-4 w-4 text-[#091E53] shrink-0" />
            )}
            <span>{message.text}</span>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <div className="xl:col-span-5 corporate-card p-5 space-y-5">
          <div>
            <label className="block text-xs font-semibold text-[#091E53] mb-1">
              Target Transaction
            </label>
            <select
              value={selectedTxId}
              onChange={(e) => setSelectedTxId(Number(e.target.value))}
              className="corporate-input"
            >
              {transactions.length === 0 && <option value={0}>Preview mode</option>}
              {transactions.map((t) => (
                <option key={t.id} value={t.id}>
                  #{t.invoice_number} — {t.vendor_or_customer_name} (
                  {formatMoney(t.total_amount, t.currency)}) [{t.status}]
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#091E53] mb-1">Layout Type</label>
              <select
                value={theme.layout_type}
                onChange={(e) =>
                  setTheme({
                    ...theme,
                    layout_type: e.target.value as ReceiptThemeConfig["layout_type"],
                  })
                }
                className="corporate-input"
              >
                <option value="corporate_modern">corporate_modern</option>
                <option value="classic_ledger">classic_ledger</option>
                <option value="minimal_compact">minimal_compact</option>
                <option value="executive_split">executive_split</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#091E53] mb-1">Header Style</label>
              <select
                value={theme.header_style}
                onChange={(e) =>
                  setTheme({
                    ...theme,
                    header_style: e.target.value as ReceiptThemeConfig["header_style"],
                  })
                }
                className="corporate-input"
              >
                <option value="banner_solid">banner_solid</option>
                <option value="accent_stripe">accent_stripe</option>
                <option value="minimal_bordered">minimal_bordered</option>
                <option value="split_badge">split_badge</option>
              </select>
            </div>
          </div>

          <div>
            <div className="text-xs font-bold uppercase text-[#174EA6] mb-2">Colors</div>
            <div className="grid grid-cols-3 gap-2.5 text-xs">
              {(
                [
                  ["Primary", "primary_color"],
                  ["Secondary", "secondary_color"],
                  ["Accent", "accent_color"],
                  ["Surface", "surface_color"],
                  ["Border", "border_color"],
                ] as const
              ).map(([label, key]) => (
                <label
                  key={key}
                  className="flex items-center justify-between rounded-lg border border-[#D5DFEA] bg-[#F5F8FC] px-2.5 py-1.5"
                >
                  <span className="font-medium text-[#091E53]">{label}</span>
                  <input
                    type="color"
                    value={theme[key]}
                    onChange={(e) => setTheme({ ...theme, [key]: e.target.value })}
                    className="h-6 w-7 cursor-pointer border-0 bg-transparent p-0"
                  />
                </label>
              ))}
            </div>
          </div>

          <div>
            <div className="text-xs font-bold uppercase text-[#174EA6] mb-2">Sections</div>
            <div className="grid grid-cols-2 gap-2 text-xs">
              {(
                [
                  ["Show Logo", "show_logo"],
                  ["Tax Breakdown", "show_tax_breakdown"],
                  ["Discount Row", "show_discount_row"],
                  ["Dept Badge", "show_department_badge"],
                  ["Verified Stamp", "show_payment_stamp"],
                  ["Footer Note", "show_notes_footer"],
                ] as const
              ).map(([label, key]) => (
                <label
                  key={key}
                  className="flex items-center gap-2 rounded-lg border border-[#D5DFEA] px-3 py-2 cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={theme[key]}
                    onChange={(e) => setTheme({ ...theme, [key]: e.target.checked })}
                    className="h-4 w-4 accent-[#2476D2]"
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#091E53] mb-1">Badge Label</label>
              <input
                value={theme.category_badge_label}
                onChange={(e) => setTheme({ ...theme, category_badge_label: e.target.value })}
                className="corporate-input"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#091E53] mb-1">Footer Note</label>
              <textarea
                rows={2}
                value={theme.footer_note}
                onChange={(e) => setTheme({ ...theme, footer_note: e.target.value })}
                className="corporate-input"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#091E53] mb-1">Logo (PNG/JPG)</label>
              <label className="corporate-btn-secondary w-full cursor-pointer text-xs">
                <ImagePlus className="h-4 w-4" />
                {logoUrl ? "Change Logo" : "Upload Logo"}
                <input
                  type="file"
                  accept=".png,.jpg,.jpeg,.webp"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleUploadLogo(f);
                  }}
                />
              </label>
            </div>
          </div>

          <div className="flex flex-wrap gap-2.5 pt-2 border-t border-[#D5DFEA]">
            <button
              onClick={handleSaveAndRenderPdf}
              disabled={saving || !activeTx}
              className="corporate-btn-primary flex-1"
            >
              {saving ? "Rendering..." : "Save & Generate PDF"}
            </button>
            {activeTx?.status === "SUCCESS" && activeTx.pdf_exists && (
              <a
                href={api.getPdfUrl(activeTx.id)}
                target="_blank"
                rel="noreferrer"
                className="corporate-btn-secondary"
              >
                <Download className="h-4 w-4" /> Open PDF
              </a>
            )}
            {activeTx?.status === "SUCCESS" && (
              <a
                href={`/receipt/${activeTx.id}`}
                target="_blank"
                rel="noreferrer"
                className="corporate-btn-secondary"
              >
                <ExternalLink className="h-4 w-4" /> Live Receipt
              </a>
            )}
          </div>
        </div>

        <div className="xl:col-span-7 corporate-card p-6 bg-[#F5F8FC]">
          <div className="flex items-center justify-between mb-3 text-xs text-[#174EA6] font-semibold">
            <span>LIVE RECEIPT PREVIEW</span>
            <span>
              {theme.layout_type} &bull; {previewCurrency}
            </span>
          </div>

          <div
            className="rounded-xl overflow-hidden shadow-md mx-auto max-w-2xl"
            style={{
              backgroundColor: theme.surface_color,
              border: `1px solid ${theme.border_color}`,
            }}
          >
            <div
              className="p-6 flex items-center justify-between gap-4"
              style={{
                background:
                  theme.header_style === "banner_solid"
                    ? theme.primary_color
                    : theme.header_style === "split_badge"
                    ? `linear-gradient(90deg, ${theme.secondary_color} 62%, ${theme.primary_color} 62%)`
                    : theme.surface_color,
                color:
                  theme.header_style === "banner_solid" || theme.header_style === "split_badge"
                    ? "#FFFFFF"
                    : theme.primary_color,
                borderLeft:
                  theme.header_style === "accent_stripe" ? `8px solid ${theme.primary_color}` : undefined,
                borderBottom: `3px solid ${theme.accent_color}`,
              }}
            >
              <div className="flex items-center gap-3">
                {theme.show_logo &&
                  (logoUrl ? (
                    <img
                      src={api.resolveAssetUrl(logoUrl)}
                      alt="Brand Logo"
                      className="h-11 w-11 object-contain rounded bg-white p-1"
                    />
                  ) : (
                    <div
                      className="h-10 w-10 rounded-lg flex items-center justify-center font-bold text-sm"
                      style={{ backgroundColor: theme.accent_color, color: theme.primary_color }}
                    >
                      PG
                    </div>
                  ))}
                <div>
                  <div className="text-xl font-bold leading-tight">{previewShop}</div>
                  <div className="text-xs opacity-85">
                    {category}
                    {previewGstin ? ` • GSTIN: ${previewGstin}` : ""}
                  </div>
                </div>
              </div>

              <div className="text-right">
                <span
                  className="inline-block rounded-full px-3 py-1 text-[10px] font-bold uppercase tracking-wider"
                  style={{ backgroundColor: theme.accent_color, color: theme.primary_color }}
                >
                  {theme.category_badge_label}
                </span>
                <div className="mt-2 text-sm font-bold">
                  Invoice #{activeTx?.invoice_number || "INV-PREVIEW"}
                </div>
              </div>
            </div>

            <div className="p-6 space-y-5 text-sm">
              <div
                className={`grid grid-cols-2 gap-4 ${
                  theme.layout_type === "executive_split" ? "rounded-lg p-3.5 bg-[#F5F8FC]" : ""
                }`}
                style={{
                  border:
                    theme.layout_type === "executive_split"
                      ? `1px solid ${theme.border_color}`
                      : undefined,
                }}
              >
                <div>
                  <div className="text-[10px] font-bold uppercase" style={{ color: theme.secondary_color }}>
                    Billed Party
                  </div>
                  <div className="font-bold mt-0.5" style={{ color: theme.primary_color }}>
                    {activeTx?.vendor_or_customer_name || "Enterprise Client"}
                  </div>
                  <div className="text-xs text-[#475569]">{activeTx?.email || "finance@client.com"}</div>
                  {activeTx?.party_gstin && (
                    <div className="text-xs text-[#475569]">GSTIN: {activeTx.party_gstin}</div>
                  )}
                </div>
                <div className="text-right">
                  <div className="text-[10px] font-bold uppercase" style={{ color: theme.secondary_color }}>
                    Metadata
                  </div>
                  <div className="text-xs text-[#091E53] mt-0.5">
                    Date:{" "}
                    {activeTx
                      ? new Date(activeTx.payment_date).toLocaleDateString()
                      : new Date().toLocaleDateString()}
                  </div>
                  {theme.show_department_badge && (
                    <div className="text-xs text-[#475569]">
                      Dept: {activeTx?.department || "Finance"} &bull; {activeTx?.status || "SUCCESS"}
                    </div>
                  )}
                </div>
              </div>

              <div className="rounded-lg overflow-hidden" style={{ border: `1px solid ${theme.border_color}` }}>
                <table className="w-full text-left text-xs">
                  <thead
                    style={{
                      backgroundColor:
                        theme.layout_type === "classic_ledger" ? "#F5F8FC" : theme.primary_color,
                      color: theme.layout_type === "classic_ledger" ? theme.primary_color : "#FFFFFF",
                    }}
                  >
                    <tr>
                      <th className="px-3 py-2.5">Description</th>
                      <th className="px-3 py-2.5 text-right">Qty</th>
                      <th className="px-3 py-2.5 text-right">Unit</th>
                      <th className="px-3 py-2.5 text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y" style={{ borderColor: theme.border_color }}>
                    {previewItems.map((it, idx) => (
                      <tr key={idx}>
                        <td className="px-3 py-2 font-medium text-[#091E53]">{it.name}</td>
                        <td className="px-3 py-2 text-right">{it.qty}</td>
                        <td className="px-3 py-2 text-right">
                          {formatMoney(it.unit_price, previewCurrency)}
                        </td>
                        <td className="px-3 py-2 text-right font-semibold">
                          {formatMoney(it.line_total, previewCurrency)}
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
                      className="rounded-lg px-3.5 py-2 text-xs"
                      style={{ border: `2px solid ${theme.accent_color}`, color: theme.primary_color }}
                    >
                      <div className="font-bold">PAYMENT VERIFIED: SUCCESS</div>
                      <div className="text-[10px]" style={{ color: theme.secondary_color }}>
                        PayGen AI Verified Invoice
                      </div>
                    </div>
                  )}
                </div>

                <div className="w-56 space-y-1.5 text-xs">
                  <div className="flex justify-between">
                    <span className="text-[#475569]">Subtotal</span>
                    <span className="font-semibold">{formatMoney(previewSub, previewCurrency)}</span>
                  </div>
                  {theme.show_tax_breakdown && (
                    <div className="flex justify-between">
                      <span className="text-[#475569]">Tax / GST</span>
                      <span className="font-semibold">{formatMoney(previewTax, previewCurrency)}</span>
                    </div>
                  )}
                  {theme.show_discount_row && previewDisc > 0 && (
                    <div className="flex justify-between">
                      <span className="text-[#475569]">Discount</span>
                      <span className="font-semibold">
                        -{formatMoney(previewDisc, previewCurrency)}
                      </span>
                    </div>
                  )}
                  <div
                    className="flex justify-between rounded-md px-3 py-2 text-sm font-bold text-white"
                    style={{ backgroundColor: theme.primary_color }}
                  >
                    <span>TOTAL</span>
                    <span>{formatMoney(previewTotal, previewCurrency)}</span>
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

              {activeTx?.status === "SUCCESS" && (
                <div
                  className="pt-4 flex flex-col items-center justify-center text-center gap-1"
                  style={{ borderTop: `1px dashed ${theme.border_color}` }}
                >
                  <a
                    href={`/receipt/${activeTx.id}`}
                    target="_blank"
                    rel="noreferrer"
                    className="p-1.5 rounded-lg bg-white inline-block"
                    style={{ border: `1px solid ${theme.border_color}` }}
                    title="Open live receipt page"
                  >
                    <img
                      src={api.getPublicQrUrl(activeTx.id)}
                      alt={`QR code for receipt #${activeTx.id}`}
                      className="h-20 w-20 object-contain"
                    />
                  </a>
                  <div
                    className="flex items-center gap-1 text-[10px] font-bold"
                    style={{ color: theme.secondary_color }}
                  >
                    <QrCode className="h-3 w-3" />
                    <span>Scan for live receipt</span>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
